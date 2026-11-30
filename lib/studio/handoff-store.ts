type Ticket = { sealed: string; exp: number }

const tickets = new Map<string, Ticket>()

function prune(now: number) {
  for (const [nonce, ticket] of tickets) {
    if (ticket.exp <= now) tickets.delete(nonce)
  }
}

export function resetHandoffTickets() {
  tickets.clear()
}

/** Process-local ticket. Used only when the durable table is not installed. */
export function rememberHandoff(nonce: string, sealed: string, exp: number) {
  prune(Date.now())
  tickets.set(nonce, { sealed, exp })
}

export function consumeHandoff(nonce: string, now = Date.now()): string | null {
  const ticket = tickets.get(nonce)
  if (!ticket) return null
  tickets.delete(nonce)
  if (ticket.exp <= now) return null
  return ticket.sealed
}

export function resolveSealedHandoff(
  nonce: string,
  found: { sealed: string | null; durable: boolean },
  now = Date.now(),
): string | null {
  if (found.sealed) return found.sealed
  if (found.durable) return null
  return consumeHandoff(nonce, now)
}

export function storeMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const code = error.code ?? ""
  const message = error.message ?? ""
  return (
    code === "PGRST202" ||
    code === "PGRST205" ||
    code === "42P01" ||
    code === "42883" ||
    /studio_handoff|studio_session_epoch|schema cache/i.test(message)
  )
}
