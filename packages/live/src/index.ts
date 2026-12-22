// Live design (docs/progress/live.md): one pen per design, everyone else sees
// each step live and rebuilds it with their own kernel. This package is the
// core with no network and no page: messages, project diffs, hashes, the
// viewer's state machine, the pen rules and the transport interface.

export { sha256, HASH_PATTERN } from "./hash.ts";
export { diffProject, applyOps, jsonEqual, ApplyError, type Json, type Op, type Path } from "./diff.ts";
export { LIVE_LIMITS, PEN_CASES, type PenState, type PenAction, type PenRefusal, type PenResult, type PenCase } from "./rules.ts";
export { penAction, settle, mayTakeIdle } from "./pen.ts";
export { penOffer, PEN_WORDS, type PenSight, type PenTap, type PenButton, type PenChip, type PenChipKind, type PenOffer } from "./pen-offer.ts";
export { PointerTracks, pointerAt, inMm, toTenths, pointerOpacity, easeShare, POINTER_EASE_MS, POINTER_STILL_MS, POINTER_FADE_MS, POINTER_APPEAR_MS, type Point, type ShownPointer } from "./pointers.ts";
export { parseMessage, encodeMessage, problem, byteLimit, utf8Bytes, AIR_COORD_MAX, type LiveMessage, type StepMessage, type ChunkMessage, type PenMessage, type HelloMessage, type ByeMessage, type PointerMessage, type LookMessage, type Parsed } from "./messages.ts";
export { cutText, toChunks } from "./chunks.ts";
export { viewerJoin, viewerFrom, viewerStep, viewerStatus, syncWait, CATCH_UP_TRIES, BUFFER_MAX, SYNC_TRIES, SYNC_WAIT_MAX, type ViewerState, type ViewerEvent, type ViewerAction, type ViewerResult, type ViewerStatus, type Assembly } from "./viewer.ts";
export { FakeNetwork, FakeTransport, seededRandom, type Transport, type TransportStatus, type FakeNetworkOptions } from "./transport.ts";
export { LiveLink, envelopeFrom, withoutMessageId, pieceFrom, penMessageFrom, refusalWords, realClock, POINTER_GAP_MS, RETRY_FIRST_MS, RETRY_MAX_MS, WAITING_AFTER_MS, WAITING_WORDS, MAX_PAGES, COPY_TRIES, type LiveCalls, type Clock, type ChannelState, type LiveChannel, type LiveSocket, type LinkOptions, type EndReason, type LinkNotice, type CatchUp } from "./link.ts";
export { Follower, BEAT_MS, QUIET_CHECK_MS, type FollowLink, type FollowPage, type FollowOptions } from "./follow.ts";
export { realtimeSocket, realtimeUrl, presenceOf, type RealtimeSocketOptions } from "./realtime.ts";
export { designLive, stepLabel, NO_FINGERPRINT, READ_AGAIN_MS, type DesignApp, type DesignChange, type DesignFollowStatus, type DesignLink, type DesignLiveOptions, type DesignServerState, type FingerprintReport } from "./design.ts";
export { designApp, DRAWN_TRIES, type LiveShell } from "./design-app.ts";
