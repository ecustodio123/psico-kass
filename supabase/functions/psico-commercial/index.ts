import { hostedCommercial } from '../../../server/psico-edge.ts'

Deno.serve(hostedCommercial(Deno.env.toObject()))
