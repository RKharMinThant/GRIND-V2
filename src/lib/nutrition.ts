// The nutrition maths lives in one file shared with the Edge Functions (it has no imports and
// no Deno or browser APIs), so the app and the server can never disagree about a target.
export * from '../../supabase/functions/_shared/nutrition'
