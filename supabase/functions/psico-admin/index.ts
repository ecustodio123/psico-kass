import { hostedAdmin } from '../../../server/admin/hosted.ts'

Deno.serve(hostedAdmin(Deno.env.toObject()))
