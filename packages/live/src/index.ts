// Live design (docs/progress/live.md): one pen per design, everyone else sees
// each step live and rebuilds it with their own kernel. This package is the
// core with no network and no page: messages, project diffs, hashes, the
// viewer's state machine, the pen rules and the transport interface.

export { sha256, HASH_PATTERN } from "./hash.ts";
export { diffProject, applyOps, jsonEqual, ApplyError, type Json, type Op, type Path } from "./diff.ts";
export { LIVE_LIMITS, PEN_CASES, type PenState, type PenAction, type PenRefusal, type PenResult, type PenCase } from "./rules.ts";
export { penAction, settle, mayTakeIdle } from "./pen.ts";
export { parseMessage, encodeMessage, problem, byteLimit, utf8Bytes, AIR_COORD_MAX, type LiveMessage, type StepMessage, type ChunkMessage, type PenMessage, type HelloMessage, type ByeMessage, type PointerMessage, type LookMessage, type Parsed } from "./messages.ts";
export { cutText, toChunks } from "./chunks.ts";
export { viewerJoin, viewerFrom, viewerStep, viewerStatus, CATCH_UP_TRIES, BUFFER_MAX, type ViewerState, type ViewerEvent, type ViewerAction, type ViewerResult, type ViewerStatus, type Assembly } from "./viewer.ts";
export { FakeNetwork, FakeTransport, seededRandom, type Transport, type TransportStatus, type FakeNetworkOptions } from "./transport.ts";
