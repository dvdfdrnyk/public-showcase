/**
 * Convert a Mongoose lean/aggregate result into the same plain JSON shape a
 * client would have received over HTTP: ObjectId → hex string, Date → ISO
 * string, `undefined` fields dropped.
 *
 * Server Components that replaced loopback `fetch('/api/...')` calls with direct
 * DB/lib calls use this so the data handed to Client Components is byte-for-byte
 * what `await res.json()` produced — preserving route parity and keeping props
 * RSC-serializable (a raw ObjectId instance is a class, not a plain object, and
 * would throw "Only plain objects can be passed to Client Components").
 *
 * This is exactly the transform the old HTTP round-trip performed (NextResponse
 * .json → res.json), minus the network hop and the redundant re-authentication.
 */
export function toPlainJSON<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
