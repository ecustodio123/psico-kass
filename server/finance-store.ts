import type { CheckoutMethod, CulqiDevsConfirmation, HostedDemoConfirmation } from '@kafka-pay/core'
import type { ParameterOrFragment, PendingQuery, Row, Sql } from 'postgres'

// postgres omits the tagged call signature from its TransactionSql declaration.
type Transaction = <T extends readonly (object | undefined)[] = Row[]>(
  template: TemplateStringsArray, ...parameters: readonly ParameterOrFragment<never>[]
) => PendingQuery<T>

export interface Actor { subject: string; role: 'buyer' | 'presenter'; email?: string }
export interface Scope { installation: string; merchant: string; group: string }
export type Scenario = 'success' | 'rejected' | 'unknown' | 'pending' | 'lost'
const quotas = {
  guest_ip: { seconds: 600, maximum: 12 },
  guest_total: { seconds: 60, maximum: 20 },
  requests: { seconds: 60, maximum: 60 },
  hold_ip: { seconds: 1200, maximum: 12 },
} as const
type Lane = keyof typeof quotas
export interface Obligation {
  id: string
  buyer_id: string
  reference: string
  service_id: string
  professional_id: string
  timezone: string
  amount_minor: number
  currency: 'PEN'
  duration_minutes: number
  buffer_minutes: number
  status: string
  current_version: number
  kafka_order_id: string | null
  kafka_installation_id: string | null
  kafka_merchant_id: string | null
  kafka_group_id: string | null
  checkout_started_at: Date | null
  financial_dispatch_blocked: boolean
  verified_attempt_id: string | null
  capture_proof_id: string | null
  confirmation_reference: string | null
  refund_key: string | null
  refund_status: string | null
  demo_scenario: Scenario
  version_live: boolean
  allocation_live: boolean
}
interface Intent {
  id: string; allocation_version: number; method: CheckoutMethod; scenario: Scenario
  request_key: string; session_key: string; dispatch_key: string
  phase: 'preparing' | 'dispatching' | 'rejected' | 'verified' | 'closed'
  interaction_id: string | null; attempt_id: string | null; previous_attempt_id: string | null
}

export class FinanceError extends Error {
  readonly code: string
  readonly status: number
  readonly retryAfter?: string

  constructor(code: string, status = 409, retryAfter?: string) {
    super(code)
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}
const fail = (code: string, status = 409): never => { throw new FinanceError(code, status) }

export function verifyEvidence(row: Obligation, proof: HostedDemoConfirmation) {
  if (proof.domain !== 'hosted_demo' || !proof.simulated || proof.installationId !== row.kafka_installation_id
    || proof.merchantId !== row.kafka_merchant_id || proof.groupId !== row.kafka_group_id
    || proof.reference !== row.reference || (row.kafka_order_id && proof.orderId !== row.kafka_order_id)
    || proof.amountMinor !== row.amount_minor || proof.currency !== row.currency
    || (proof.capture && (!proof.attemptId || proof.capture.proofId !== `demo_${proof.attemptId}`))
    || (row.verified_attempt_id && proof.capture && row.verified_attempt_id !== proof.attemptId)
    || (row.capture_proof_id && proof.capture && row.capture_proof_id !== proof.capture.proofId)) fail('incompatible_evidence')
}

export function financeStore(sql: Sql, scope: Scope) {
  function checkScope(b: Obligation) {
    if (b.checkout_started_at && (b.kafka_installation_id !== scope.installation
      || b.kafka_merchant_id !== scope.merchant || b.kafka_group_id !== scope.group)) fail('payment_profile_mismatch')
  }
  async function takeLimit(lane: Lane, fingerprint: string, tx: Transaction = sql) {
    const { seconds, maximum } = quotas[lane]
    const [window] = await tx<{ wait: number }[]>`
      insert into psico_kass.public_booking_limits as quota (lane,fingerprint,expires_at,hits)
      values (${lane},${fingerprint},statement_timestamp()+make_interval(secs=>${seconds}),1)
      on conflict (lane,fingerprint) do update set
        expires_at=case when quota.expires_at<=statement_timestamp() then excluded.expires_at else quota.expires_at end,
        hits=case when quota.expires_at<=statement_timestamp() then 1 else least(quota.hits+1,${maximum}+1) end
      returning case when hits>${maximum} then greatest(1,ceil(extract(epoch from expires_at-statement_timestamp())))::int
        else 0 end as wait
    `
    return window.wait
  }
  function withActor<T>(actor: Actor, work: (tx: Transaction) => Promise<T>) {
    return sql.begin(async transaction => {
      const tx = transaction as unknown as Transaction
      await tx`select set_config('psico_kass.subject',${actor.role === 'buyer' ? actor.subject : ''},true),
        set_config('psico_kass.group',${actor.role === 'presenter' ? scope.group : ''},true)`
      return work(tx)
    }) as Promise<T>
  }
  async function lookup(tx: Transaction, id: string | null, locked = false) {
    const [row] = await tx<Obligation[]>`
      select b.*, (b.status='held' and a.status='held' and a.expires_at > clock_timestamp()) as version_live,
        (a.status='held' and a.expires_at > clock_timestamp()) as allocation_live
      from psico_kass.bookings b join psico_kass.allocations a
        on a.booking_id=b.id and a.version=b.current_version
      where (${id}::uuid is null or b.id=${id}::uuid)
      order by b.created_at desc, b.id
      limit 1
      ${locked ? tx`for update of b` : tx``}
    `
    return row as Obligation | undefined
  }
  async function rowForUpdate(tx: Transaction, id: string) {
    const initial = await lookup(tx, id)
    if (!initial) return fail('booking_not_found', 404)
    await tx`select pg_advisory_xact_lock(hashtextextended('psico:professional:' || ${initial.professional_id},0))`
    const locked = await lookup(tx, id, true)
    if (!locked) return fail('booking_not_found', 404)
    return locked
  }
  async function intent(tx: Transaction, id: string) {
    const [row] = await tx<Intent[]>`
      select * from psico_kass.payment_intents where booking_id=${id}::uuid order by created_at desc,id limit 1
    `
    return row as Intent | undefined
  }

  return {
    async issue(digest: string) {
      await sql`insert into psico_kass.demo_access(digest,role) values (${digest},'buyer')`
    },
    async accept(digest: string, actor: Actor) {
      return Boolean((await sql`update psico_kass.demo_access set subject=${actor.subject}::uuid
        where digest=${digest} and role=${actor.role} and subject is null and expires_at > clock_timestamp()
        returning subject`).length)
    },
    async canRedeem(digest: string) {
      return Boolean((await sql`select 1 from psico_kass.demo_access
        where digest=${digest} and subject is null and expires_at > clock_timestamp()`).length)
    },
    async access(actor: Actor) {
      const [row] = await sql<{ public_buyer: boolean }[]>`
        select public_buyer from psico_kass.demo_access where subject=${actor.subject}::uuid and role=${actor.role}
      `
      return row
    },
    takeLimit,
    prepareGuest(digest: string, fingerprint: string) {
      return sql.begin(async transaction => {
        const tx = transaction as unknown as Transaction
        const wait = await takeLimit('guest_ip', fingerprint, tx) || await takeLimit('guest_total', '0'.repeat(64), tx)
        if (wait) return wait
        await tx`delete from psico_kass.public_booking_limits where (lane,fingerprint) in (
          select lane,fingerprint from psico_kass.public_booking_limits
          where expires_at<statement_timestamp()-interval '1 hour'
          order by expires_at limit 100 for update skip locked)`
        await tx`select psico_kass.issue_guest_invite(${digest},${scope.group}::uuid)`
        await tx`insert into psico_kass.demo_access(digest,role,public_buyer) values (${digest},'buyer',true)`
        return 0
      }) as Promise<number>
    },
    get: (actor: Actor, id: string) => withActor(actor, tx => lookup(tx, id)),
    list(actor: Actor) {
      return withActor(actor, tx => tx`
        select b.id,b.buyer_id as "buyerId", b.reference,
          case when b.status='held' and a.expires_at<=clock_timestamp() then 'expired' else b.status end as status,
          b.demo_scenario as scenario, b.financial_dispatch_blocked as "financialBlocked",
          b.refund_status as "refundStatus", b.confirmation_reference as "confirmationReference",
          to_char(a.starts_at at time zone b.timezone, 'YYYY-MM-DD HH24:MI') as slot
        from psico_kass.bookings b join psico_kass.allocations a on a.booking_id=b.id and a.version=b.current_version
        where b.kafka_group_id=${scope.group}::uuid order by b.created_at desc limit 50
      `)
    },
    authorize(actor: Actor, id: string) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        checkScope(b)
        if (b.kafka_order_id || !b.version_live) return b
        if (b.amount_minor !== 6000 || b.currency !== 'PEN') fail('invalid_commercial_amount')
        await tx`update psico_kass.bookings set kafka_group_id=${scope.group}::uuid,
          kafka_merchant_id=${scope.merchant}::uuid,kafka_installation_id=${scope.installation}::uuid,
          checkout_started_at=coalesce(checkout_started_at,clock_timestamp()) where id=${id}::uuid`
        return (await lookup(tx, id))!
      })
    },
    bind(actor: Actor, id: string, order: string) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        checkScope(b)
        if (!b.checkout_started_at || (b.kafka_order_id && b.kafka_order_id !== order)) fail('order_mismatch')
        if (!b.kafka_order_id) await tx`update psico_kass.bookings set kafka_order_id=${order}::uuid where id=${id}::uuid`
        return { ...b, kafka_order_id: order }
      })
    },
    scenario(actor: Actor, id: string, scenario: Scenario) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        if (!b.version_live || b.financial_dispatch_blocked) fail('financial_dispatch_locked')
        await tx`update psico_kass.bookings set demo_scenario=${scenario} where id=${id}::uuid`
      })
    },
    prepare(actor: Actor, id: string, key: string, method: CheckoutMethod) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        checkScope(b)
        const [same] = await tx<Intent[]>`select * from psico_kass.payment_intents where booking_id=${id}::uuid and request_key=${key}::uuid`
        if (same) {
          if (same.method !== method) fail('idempotency_conflict')
          return same
        }
        if (!b.version_live || !b.kafka_order_id || b.refund_key) return fail('booking_not_payable')
        const prior = await intent(tx, id)
        if (b.financial_dispatch_blocked) {
          if (prior?.phase === 'preparing' && prior.method === method) return prior
          return fail('financial_dispatch_locked')
        }
        if (prior && prior.phase !== 'rejected' && prior.phase !== 'closed') return fail('financial_dispatch_locked')
        const [item] = await tx<Intent[]>`insert into psico_kass.payment_intents
          (booking_id,allocation_version,request_key,method,scenario,previous_attempt_id)
          values(${id}::uuid,${b.current_version},${key}::uuid,${method},${b.demo_scenario},${prior?.attempt_id ?? null}::uuid)
          returning *`
        await tx`update psico_kass.bookings set financial_dispatch_blocked=true where id=${id}::uuid`
        return item
      })
    },
    dispatch(actor: Actor, id: string, item: Intent, interaction: string) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        const current = await intent(tx, id)
        if (current?.id !== item.id || current.phase !== 'preparing') return false
        if (!b.version_live || b.current_version !== current.allocation_version) {
          await tx`update psico_kass.payment_intents set phase='closed' where id=${item.id}::uuid`
          await tx`update psico_kass.bookings set financial_dispatch_blocked=false where id=${id}::uuid`
          return false
        }
        await tx`update psico_kass.payment_intents set phase='dispatching', interaction_id=${interaction}::uuid where id=${item.id}::uuid`
        return true
      })
    },
    recordAttempt(actor: Actor, id: string, item: Intent, attempt: string) {
      return withActor(actor, async tx => {
        await rowForUpdate(tx, id)
        await tx`update psico_kass.payment_intents set attempt_id=${attempt}::uuid
          where id=${item.id}::uuid and (attempt_id is null or attempt_id=${attempt}::uuid)`
      })
    },
    apply(actor: Actor, id: string, proof: HostedDemoConfirmation | CulqiDevsConfirmation, declined: boolean, replacement?: { date: string; time: string }) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        checkScope(b)
        const demo = proof.domain === 'hosted_demo'
        if (demo) verifyEvidence(b, proof)
        else if (proof.environment !== 'test' || !b.kafka_order_id || proof.orderId !== b.kafka_order_id
          || proof.installationId !== b.kafka_installation_id || proof.merchantId !== b.kafka_merchant_id
          || proof.groupId !== b.kafka_group_id || proof.reference !== b.reference
          || proof.amountMinor !== b.amount_minor || proof.currency !== b.currency
          || (b.verified_attempt_id && proof.attemptId !== b.verified_attempt_id)
          || (b.capture_proof_id && proof.capture?.proofId !== b.capture_proof_id)) fail('incompatible_evidence')
        if (!b.kafka_order_id) await tx`update psico_kass.bookings set kafka_order_id=${proof.orderId}::uuid where id=${id}::uuid`
        const current = await intent(tx, id)
        if (!current || current.phase === 'preparing' || current.phase === 'closed') {
          if (proof.capture || replacement) fail('incompatible_evidence')
          return
        }
        if (proof.attemptId && (current.attempt_id ? current.attempt_id !== proof.attemptId : current.previous_attempt_id === proof.attemptId)) {
          if (replacement) fail('incompatible_evidence')
          return
        }
        if (proof.attemptId && !current.attempt_id) await tx`update psico_kass.payment_intents set attempt_id=${proof.attemptId}::uuid where id=${current.id}::uuid`
        if (declined && proof.financialState === 'not_paid' && proof.attemptId && current.phase === 'dispatching') {
          await tx`update psico_kass.payment_intents set phase='rejected' where id=${current.id}::uuid`
          await tx`update psico_kass.bookings set financial_dispatch_blocked=false where id=${id}::uuid`
          return
        }
        if (!proof.capture || !proof.attemptId) {
          if (replacement) fail('ineligible_evidence')
          return
        }
        if (current.method !== proof.capture.method || current.phase === 'rejected') fail('incompatible_evidence')
        if (b.status === 'confirmed' || b.status === 'refunded') {
          if (replacement) fail('booking_already_resolved')
          return
        }
        const eligible = proof.eligible && proof.financialState === 'paid' && !b.refund_key && (demo
          ? proof.refunds.status === 'none' && proof.refunds.confirmedMinor === 0
            && proof.refunds.pendingMinor === 0 && proof.refunds.uncertainMinor === 0
          : !proof.reviewRequired && proof.capture.settlement === 'capture')
        if (replacement && (!eligible || b.status !== 'paid_pending_resolution')) fail('ineligible_evidence')
        const observed = Date.parse(proof.observedAt)
        if (!Number.isFinite(observed) || Math.abs(Date.now() - observed) > 20_000) fail('stale_evidence')
        await tx`update psico_kass.payment_intents set phase='verified',attempt_id=${proof.attemptId}::uuid where id=${current.id}::uuid`
        let confirmed = false
        let version = b.current_version

        if (replacement) {
          await tx`select psico_kass.release_due(${b.professional_id}::uuid)`
          const [slot] = await tx<{ free: boolean }[]>`select exists (
            select 1 from jsonb_array_elements(psico_kass.availability(${b.service_id},${b.professional_id}::uuid)->'slots') s
            where s->>'date'=${replacement.date} and s->>'time'=${replacement.time} and s->>'status'='available'
          ) as free`
          if (!slot?.free || b.allocation_live) fail('slot_unavailable')
          version += 1
          await tx`insert into psico_kass.allocations (booking_id,version,professional_id,starts_at,ends_at,busy_until,expires_at,status)
            select ${id}::uuid,${version},${b.professional_id}::uuid,
              start_at,start_at+make_interval(mins=>${b.duration_minutes}),
              start_at+make_interval(mins=>${b.duration_minutes + b.buffer_minutes}),clock_timestamp(),'confirmed'
            from (select ((${replacement.date}::date + ${replacement.time}::time) at time zone ${b.timezone}) as start_at) t`
          confirmed = true
        } else if (eligible && b.version_live && b.current_version === current.allocation_version) {
          const [allocation] = await tx`update psico_kass.allocations set status='confirmed',updated_at=clock_timestamp()
            where booking_id=${id}::uuid and version=${version} and status='held' and expires_at > clock_timestamp()
            returning version`
          confirmed = Boolean(allocation)
        }
        if (!confirmed) {
          await tx`update psico_kass.allocations set status='expired',updated_at=clock_timestamp()
            where booking_id=${id}::uuid and version=${version} and status='held' and expires_at <= clock_timestamp()`
        }
        const refund = demo && proof.refunds.status !== 'none' ? proof.refunds.status : b.refund_status
        const status = confirmed ? 'confirmed' : refund === 'total' ? 'refunded' : 'paid_pending_resolution'
        await tx`update psico_kass.bookings set status=${status},current_version=${version},
          verified_attempt_id=${proof.attemptId}::uuid,capture_proof_id=${proof.capture.proofId},refund_status=${refund},
          confirmed_at=case when ${Boolean(confirmed)} then clock_timestamp() else null end,
          confirmation_reference=case when ${Boolean(confirmed)} then gen_random_uuid() else null end
          where id=${id}::uuid`
      })
    },
    refund(actor: Actor, id: string, proof: HostedDemoConfirmation) {
      return withActor(actor, async tx => {
        const b = await rowForUpdate(tx, id)
        verifyEvidence(b, proof)
        if (b.status !== 'paid_pending_resolution' || b.allocation_live || !b.capture_proof_id || !proof.capture
          || proof.refunds.status === 'total' || (!b.refund_key && !proof.eligible)) fail('refund_not_allowed')
        if (b.refund_key) return b.refund_key
        const [row] = await tx<{ refund_key: string }[]>`update psico_kass.bookings set refund_key=gen_random_uuid(),refund_status='requested'
          where id=${id}::uuid returning refund_key`
        return row.refund_key
      })
    },
  }
}
