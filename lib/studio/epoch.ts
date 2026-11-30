/** Best-effort logout signal. A missing function means the migration is not applied yet. */
export async function bumpStudioEpoch(supabase: { rpc: (fn: string) => PromiseLike<unknown> }) {
  try {
    await supabase.rpc("bump_studio_epoch")
  } catch {
    // The epoch table is optional until the handoff migration is applied.
  }
}