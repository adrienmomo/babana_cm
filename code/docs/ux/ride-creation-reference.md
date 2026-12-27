# Ride creation: the reference flow (video of 10 December 2026)

**Source**: `WhatsApp Video 2026-12-10 at 13.56.47.mp4` (57 s, 288×640). Screen recording of the
**reference ride-hailing** client app on Android, in Yaoundé, with **device location switched off** at the start.
The user sets a destination, then changes the pickup twice, sees a price, and backs out without
ordering.

This note records what the video shows **before** any change to the Babana client. Anything
inferred rather than seen is marked *(inferred)*.

**Follow-up (same day):** the decisions taken on this note (destination-first flow, Home and Quote
merged into a route screen, one-tap location in both apps, L6-06 map-first priority lifted) and
what was built are in `amoa/questions/RIDE-CREATION-2026-12-10.md`.

---

## 1. Timeline

| Time | User action | What the app does |
|---|---|---|
| 0:00 | Taps the app icon | Red splash, then white splash with the logo (0:01 to 0:03). |
| 0:04 | — | Home renders: two service tiles (*Livraison*, *Courses · à partir de 4 min*), a **« Où allons-nous ? »** pill, two recent places (*Yaounde Nsimalen Airport Entrance*, *Playce carrefour*), a *Ajouter une photo* profile nudge. Promo banners load as grey skeletons. |
| 0:05 | — | **Android system dialog** *« Pour poursuivre, votre appareil doit utiliser la précision de la localisation »* (Google Play Services location-settings prompt: switches device location on in one tap, no trip to Settings). Shown at launch, before any user intent. |
| 0:06.5 | *Non, merci* | Home gains a header *Votre position ›* and a card: **« Nous ne savons pas où vous êtes — Précisez votre adresse ou activez la localisation »** with two buttons, **Saisir une adresse** and **Activer**. Nothing else is blocked. |
| 0:17 | *Activer* (on the card) | Same system dialog again. |
| 0:18 | *Non, merci* | Back to the same home. |
| 0:19.7 | Taps **« Où allons-nous ? »** | Full-screen **address sheet**. Two stacked fields: *Prise en charge* **already filled with « Mfou »** (no GPS, so the source is not visible: last known position, network location or last pickup, *inferred*), *Destination* focused with keyboard open, placeholder *« Où allez-vous ? »*, and a **Carte** button (pick on map). Grey skeleton rows for 0.5 s, then five suggestions with a category icon and a locality line: airport ✈, shopping 🧺, bar 🍸, hospital 🏥, university 🎓. Several are in Mfou, so they appear biased around the pickup *(inferred)*. |
| 0:24 | Taps *Yaounde Nsimalen International Airport* | Skeleton, the sheet collapses into a summary card, then the **route screen** opens directly. There is **no « Next » button**: selecting the destination is the confirmation. |
| 0:25 | — | **Route screen**, see §2.C. Red top banner *« La détermination de la situation est désactivée — Impossible de déterminer votre emplacement ›»*. Pickup pin at Mfou (spinner, then icon), route line to the airport, trip duration **53 min** next to the destination. The CTA shows *Commander* for about half a second, then turns grey: **« Oups, tous les chauffeurs sont occupés »**. Every vehicle class shows « — ». |
| 0:28.8 | Taps the pickup row | Address sheet reopens, now editing the pickup. The suggestions are specific to the pickup: **« Votre position — Prise en charge à l'emplacement indiqué par les données GPS »** pinned first, then *Mfou*, then the airport. |
| 0:31 | Taps the pickup field | The field becomes editable: orange pickup icon, **×** to clear, **Carte** button. |
| 0:33 | Deletes a letter, leaving « Mfo » | Skeleton, then typed results with the **match highlighted** and a **distance per result**: *Mfou 8,1 km*, *Mfou Village 8,3 km*, *Mfoundi Mall 13,2 km*, *Hospital District de Mfou 7,8 km*. The distance's reference point is not identifiable from the video. |
| 0:35.8 | Taps **« Votre position »** | System location dialog again (third time). |
| 0:37.3 | *Activer* | Location icon appears in the status bar. The pickup field briefly reads *« D'où partez-vous ? »* (cleared), and the app returns to the route screen **still on « Mfou »**: no fix yet, so it silently kept the previous pickup *(inferred)*. The red banner is gone. |
| 0:42.6 | Taps the pickup row again | Same sheet, same three suggestions. |
| 0:44.2 | Taps **« Votre position »** again | Skeleton, pickup *« D'où partez-vous ? »* while resolving. The sheet closes and the map flies to Yaoundé. The pickup pin shows a spinner, then the pickup label becomes **« Rue 4.188 »** (reverse geocoding, shown as a plain street name). |
| 0:46 | — | The route redraws **progressively** (animated green line) from the new pickup to the airport. Trip duration **36 min**. The pickup pin shows **« 2 min »**, the nearest-car ETA. Classes are priced in place: *Éco 2 min ⚡4 900–7 350 F*, *Confort 5 min à partir de 6 600 F*, *Moto —*, *Confort+ —*. The CTA turns into an active red **Commander**. |
| 0:50.9 | Taps the back arrow | The route is discarded. Home is now **map-first** (location on): full map, back and my-location buttons, bottom sheet with *« Où allons-nous ? »* and three recents, **Mfou now among them**. The pickup chosen earlier was saved as a recent without any order. |

---

## 2. The screens

### A. Home, location off

- **The destination is the entry point.** The pickup is never asked for up front.
- Location off produces a **non-blocking card** offering two ways out: type an address, or enable
  location. Enabling goes through the **system resolution dialog** (one tap), not the app settings.
- Recent places are directly on home, one tap away.

### B. Address sheet (shared by pickup and destination)

- Both points are always visible, stacked: *Prise en charge* above *Destination*. The field being
  edited has a coloured icon, a **×** to clear it and a **Carte** button to pick on the map
  instead of typing.
- **Zero-query suggestions** before any typing: history plus nearby popular places, each with a
  category icon and a locality subtitle.
- For the pickup, **« Votre position »** is always the first row. It is the explicit way back to GPS.
- Typed results highlight the match and show a distance.
- Loading uses **skeleton rows**, never a spinner.
- **Selecting a result confirms it.** There is no validate button.

### C. Route and offer screen (pricing and map merged)

- Map at the top: pickup pin (with the nearest-car ETA once known), destination pin, **route
  line**, back arrow.
- A small chip at top left (car · F · walking person) turns yellow « F+ » once GPS is on. Its
  purpose cannot be identified from the video.
- Bottom sheet:
  - Pickup row (tap it to edit). Destination row with the trip duration, plus an **Arrêts** button.
  - Tabs: *Courses* / *Livraison*.
  - **Every vehicle class is quoted at once**, in a horizontal row (Moto, Éco, Confort, Confort+).
    Each shows the nearest ETA and a price, or a range when demand is high (⚡). « — » means
    unavailable.
  - Bottom bar: payment method (Orange Money logo), the main CTA, and an options icon.
- **No driver is reported through the CTA itself** (*« Oups, tous les chauffeurs sont occupés »*,
  disabled), not through a separate message.
- Changing a point updates the route, durations and prices **in place**, without leaving the screen.

### D. Home, location on

The map fills the screen, with *« Où allons-nous ? »* and recents in a bottom sheet. The
card-based home of §A was a fallback for having no position.

---

## 3. Reference-app glitches seen in the video (not to copy)

1. **The location dialog fired three times.** The first time was at launch, before the user had
   expressed any intent.
2. **Choosing « Votre position » right after enabling location silently kept the old pickup.** The
   user had to do it twice. A visible "locating…" state that waits for the fix would have avoided
   it.
3. **The CTA flashed « Commander » for about half a second** before availability was known, then
   turned into « Oups… ». It should not look actionable until availability is known.
4. **The pickup was pre-filled with a place roughly 25 km from the device** (Mfou, against a GPS
   position in Yaoundé), with nothing saying it was a guess.

---

## 4. Babana today: the same journey

Code: [HomeScreen.tsx](../../apps/client/src/screens/HomeScreen.tsx),
[QuoteScreen.tsx](../../apps/client/src/screens/QuoteScreen.tsx),
[location.ts](../../apps/client/src/location.ts),
[placeLabel.ts](../../apps/client/src/placeLabel.ts),
[PlaceSearchField.tsx](../../packages/ui/src/PlaceSearchField.tsx),
[places.ts (Google)](../../packages/maps/src/providers/google/places.ts).

1. **Launch** → `HomeScreen` mounts and calls `getCurrentPosition()`. That shows the Android
   **runtime permission** dialog (`ACCESS_FINE_LOCATION`), then requests a high-accuracy fix with
   a 10 s timeout.
   - **Success**: the map centres on the position. Reverse geocoding sets *Départ* = **« vers
     <repère> »**, and the active slot switches to *Arrivée*.
   - **Failure**: the map stays on Douala (4.0511, 9.7679), and a banner gives a cause-specific
     message plus **Réessayer**. *Départ* reads « Glissez la carte ou recherchez ».
   - **Device location off** (the reference app's case): presumably `position-unavailable`, which says « Vérifiez
     que le GPS est activé ». The user then has to find the system setting themselves; there is
     no one-tap enable. *(inferred, to check on a device)*
2. **Designating a point**: the map is always visible, with a **fixed reticle** coloured by the
   active slot.
   - **Primary way** (spec L6-06): drag the map. It reverse-geocodes on release.
   - **Secondary way**: the floating search field at the top. It searches from 3 characters with a
     400 ms debounce, using Google Text Search with `regionCode: 'cm'` only (no proximity bias).
     Results show a label only (no distance, no category, no locality line).
   - While *Arrivée* is active, **3 recent-destination chips** appear, taken from ride history. They
     only exist after rides have been ordered.
3. **Changing the pickup**: tap the *Départ* row. The map recentres on it, then drag or search.
4. **Stops**: « + Ajouter un arrêt » once both points are set.
5. **« Suivant »** (enabled when both points are set) → `QuoteScreen`, a separate screen with **no
   map and no route line**. It shows:
   - a summary of the points;
   - the *Standard* / *Confort* cards, quoted **one class at a time** (switching class re-quotes);
   - the amount, payment mode, *« Moto à X min »* or *« Aucune moto à proximité »*;
   - the **full fare breakdown**, distance · duration, a validity countdown;
   - the landmark note for the driver, and **Commander**.
6. **Editing a point from the quote** means going back to Home.

### Side by side

| | Reference app | Babana today |
|---|---|---|
| Entry point | « Où allons-nous ? » (destination first) | Map + reticle, *Départ* then *Arrivée* |
| Pickup without GPS | Pre-filled anyway (source unknown), editable | Empty, map on Douala, banner + Réessayer |
| Enabling location | One-tap system dialog (Play Services) | Runtime permission only; device location must be switched on by hand |
| Primary designation | List and text search; map is the **Carte** button | **Map under reticle** (L6-06); search is secondary |
| Zero-query suggestions | History + nearby places, category icons | 3 recent destinations (from orders only), arrival only |
| Search results | Highlight, locality, **distance** | Label only, Cameroon bias only |
| Back to GPS | « Votre position » row, always first | « Réessayer » on the error banner; otherwise drag the map |
| Confirming a point | Selecting it is enough | Selecting/dragging fills the slot; then **Suivant** |
| Route line | Yes, animated, on the pricing screen | None on Home or Quote (`@babana/maps` already supports `route`, `frameRoute`, `fetchRoute`) |
| Pricing screen | Same screen as the map; points editable in place | Separate screen; editing means going back |
| Vehicle classes | All quoted at once, ETA per class | One class quoted at a time |
| Price display | Single price or range, no breakdown | Single amount + **visible breakdown** (D20, L6-07) |
| Nearest-vehicle ETA | On the pickup pin (« 2 min ») | Text line in the quote box |
| No vehicle available | Disabled CTA « Oups, tous les chauffeurs sont occupés » | Quote: « Aucune moto à proximité » (Home shows nothing, 24 October decision) |
| Recents | Include the pickups chosen, even without ordering | Destinations of past orders only |

---

## 5. Where copying the reference app would collide with what is already decided

These do not rule anything out, but each needs an explicit decision before code changes.

1. **L6-06, map-first designation.** The spec says the map designation must be « le chemin le plus
   court, la recherche textuelle un complément », and criterion 2 says the map must be reachable
   without going through search. The reference app inverts this: list and search first, map behind a
   **Carte** button. A destination-first sheet is compatible only if the map stays one tap away
   and is the obvious path in neighbourhoods without names.
2. **L6-06, « vers <lieu> ».** Reverse-geocoded labels must state that they are approximate.
   The reference app shows *« Rue 4.188 »* flat. We keep « vers ».
3. **L6-07 and D20, the breakdown visible without interaction.** The reference app shows only a price (or a
   range) per class. Quoting every class at once is fine, but the breakdown of the selected class
   must stay on screen.
4. **Invariant 3.** Prices per class must come from the server. That means either one `/quote` per
   class in parallel, or a multi-class quote endpoint. That is a contract change in
   `@babana/contracts` (D17), not something to compose in the app.
5. **The 24 October product decision** (no message on Home when no moto is nearby). The reference app puts
   unavailability in the CTA. This only concerns the pricing step, where we already say
   « Aucune moto à proximité ».
6. **One-tap location enabling** needs the Play Services `SettingsClient` resolution. Nothing in
   the client does this today. It means a native module or a new dependency, which **must be
   flagged before it is added** (CLAUDE.md).
7. **É8.** A route line drawn from Google routing follows the car model. That is fine for display,
   but durations shown must keep going through the correction factor (L10-03).
8. **The web export (D22).** Any new sheet or location prompt has its web variant inside the
   shared packages, never through `Platform.OS` in a screen.

---

## 6. Open questions before touching code

1. **Entry point**: keep map + reticle as the first screen and add a destination sheet on top, or
   go destination-first like the reference app with the map behind « Carte »? (The second touches L6-06.)
2. **Merge Home and Quote** into one route screen (map + route + classes + Commander), or keep two
   screens and only add the route line to Quote?
3. **All classes quoted at once**: worth a contract change, or keep one class at a time?
4. **Pickup when there is no GPS**: stay empty (today), or pre-fill from the last pickup used,
   clearly marked as such?
5. **« Votre position » row** in the pickup search: add it? It is cheap, and it fixes the
   « how do I get back to GPS » gap.
6. **One-tap location enable**: worth the native dependency?
7. **Zero-query suggestions**: recents only (server-side, from orders), or also places chosen
   without ordering, which would need local storage on the phone?
