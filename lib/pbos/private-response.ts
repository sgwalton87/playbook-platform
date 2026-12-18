/** Apply the same privacy policy to successful responses and errors. */
export function privateResponse(body: unknown, {status = 200}: {status?: number} = {}) {
  return Response.json(body, {
    status,
    headers: {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
  });
}
