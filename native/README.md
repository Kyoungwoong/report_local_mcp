# Calendar bridge

`pnpm build:calendar` compiles the Swift EventKit helper into
`dist/native/LocalDevLogCalendarBridge.app` and applies a local ad-hoc signature.
TypeScript sends one JSON request on stdin and receives one JSON response on
stdout; diagnostics belong on stderr.

The bridge requires macOS 14 or newer and full Calendar access because it must
list writable calendars and find an existing event by its stable marker. It
only creates an explicitly approved all-day event in the configured Calendar.
It never infers work duration, creates a Calendar, or modifies/deletes an
unrelated event.

The source release does not distribute a notarized binary. See
`docs/installation.md` for permission and code-signing implications.
