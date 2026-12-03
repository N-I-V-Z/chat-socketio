# Client design language

The client is a Vietnamese messaging product with a dark luxury glass direction. Keep conversation content primary; use layered translucent surfaces, fine cool borders, and restrained cyan-to-indigo light for depth rather than decoration.

## Foundations

- `src/index.css` owns semantic RGB variables. `tailwind.config.js` maps them to `canvas`, `surface`, `surface-muted`, `ink`, `muted`, `line`, `accent`, `danger`, `success`, and `champagne`.
- The canvas is obsidian navy (`#090D16`); elevated panels use translucent navy with backdrop blur, a subtle inner edge, and cool tinted shadows. Cyan/blue/indigo is the primary action gradient; champagne is reserved for admin emphasis.
- Use Plus Jakarta Sans for interface text and JetBrains Mono for timestamps, counters, and audit metadata. Keep paragraphs readable, headlines compact, and labels limited.
- Use Lucide icons with a consistent fine stroke. Shared controls retain a 44 px minimum target and visible keyboard focus.
- `framer-motion` handles interactive motion. Prefer transform and opacity, use spring transitions sparingly, and honor `prefers-reduced-motion`.

## Product surfaces

- Auth: keep the form primary on small screens; the wide-screen glass showcase contains a looping sample conversation only and never represents live user data.
- Chat: contacts and the selected conversation form the main hierarchy. Keep current peer, message/read state, connection state, call state, and presence easy to distinguish. Long text must wrap without horizontal scrolling.
- Presence: pair status color with text. A breathing green indicator marks online; unread state remains separately legible.
- Video calls: the remote camera owns the main stage. Keep local and remote video elements mounted while switching the local preview size.
- Admin: expose user and audit information with consistent badges, responsive tables/cards, accurate KPI totals, and explicit loading, empty, and error states. Poll incremental audit metadata every 10 seconds only while the first audit page is open; background refreshes do not create view events.

## Implementation rules

- Add reusable primitives under `src/shared/ui` only when multiple features need them. Keep feature-specific views under `src/features`.
- Keep API responses and Socket.IO payloads out of presentational components; adapt data at the feature boundary.
- Keep the interface in Vietnamese. Do not let ambient motion compete with messages or important status.
- Review keyboard, 320 px width, loading, empty, error, and reduced-motion states when changing a surface.
