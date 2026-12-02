# Google Play — permission declarations

Ready-to-paste texts for Play Console → App content, written for the Google Play review team.
Each one describes what the code does today. Update the text whenever the behaviour changes.

## Babana Pro (`cm.babana.driver`)

### Location permissions — background location (`ACCESS_BACKGROUND_LOCATION`)

**Core feature that needs it**

> Babana Pro is the driver app of a motorcycle-taxi service in Douala, Cameroon. While a driver
> is "online" (available for rides) or carrying a passenger, the app sends the driver's position
> to our dispatch server. Dispatch uses it to offer each ride request to the nearest available
> driver. During a ride, the passenger follows the driver's approach and route on a live map.
> Drivers keep the app in the background while riding, for example to use another navigation app
> or take a call. Without background location, a driver disappears from dispatch as soon as they
> leave the app, stops receiving ride requests, and the passenger's map freezes in the middle of
> the ride.

**When location is collected**

> Only while the driver has switched themselves online, and during a ride they accepted. A
> persistent "Babana Pro" notification is shown for that whole period. Going offline stops
> collection and removes the notification. No location is collected while offline.

**Prominent disclosure: gap to fix before review.** Today the app shows a blocker card when the
driver tries to go online ("Autoriser la position en arrière-plan — Choisissez « Toujours
autoriser » pour recevoir des courses écran éteint"), and it requests background location only
after foreground location is granted. Google's policy asks for an in-app disclosure, *before* the
system dialog, that states that location is collected, what it is used for, and that this
happens when the app is closed or not in use. Proposed text (French, in the app):

> « Babana Pro collecte votre position pour vous proposer les courses proches et permettre au
> client de suivre votre arrivée, y compris lorsque l'application est fermée ou en arrière-plan,
> tant que vous êtes en ligne. »

Once the app shows that text, the declaration can say:

> Before asking for the system permission, the app shows a disclosure stating that location is
> collected to offer nearby rides and let the passenger follow the driver, including when the app
> is closed, while the driver is online. The driver cannot go online until both foreground and
> background location are granted.

**Video:** a short phone recording (≤ 30 s, unlisted YouTube link) showing:
1. the disclosure screen,
2. the system permission dialog,
3. switching online, with the persistent notification,
4. switching to another app, with the position still updating on the dispatch side,
5. going offline, with the notification gone.

*Still to record.*

### Foreground service — `FOREGROUND_SERVICE_LOCATION`

> Type: location. The service runs only while the driver is online or on a ride. It keeps position
> updates flowing to dispatch while the app is in the background, and it shows the persistent
> "online" notification. The driver starts it by going online and stops it by going offline. It
> cannot be deferred or interrupted: a delayed position means a ride request goes to a farther
> driver, or a passenger sees their driver frozen on the map.

### Microphone — `RECORD_AUDIO`

> Used only by the safety centre. If a dispute or threat happens with a passenger, the driver can
> manually start an audio recording (up to 10 minutes) and stop it. The recording is uploaded to
> our back office, attached to the driver and to the ride if there is one, so our support team can
> settle the incident. Recording never starts on its own and never runs in the background without
> the driver's action. The microphone permission is requested the first time the driver taps
> "record".

### Display over other apps — `SYSTEM_ALERT_WINDOW`

There is no Play form for this permission. Put this in the review notes / App access instructions:

> While the driver is online and the app is in the background, a small floating Babana bubble
> stays on screen. Tapping it reopens the app, and when a new ride request arrives, the app is
> brought to the front so the driver can accept it within the short response window. The
> permission is requested once, after the first successful switch to online, through Android
> settings. The app works without it: drivers then rely on the notification only.

### Data safety (driver)

| Data | Collected | Shared | Purpose | Optional |
|---|---|---|---|---|
| Precise location | Yes | No | App functionality (dispatch, live tracking) | No |
| Phone number | Yes | No | Account management (OTP sign-in) | No |
| Name, photos (ID / licence documents) | Yes | No | Account management (driver verification) | No |
| Audio recordings | Yes | No | App functionality (safety incidents) | Yes |
| Financial info (prepaid balance, ride payments) | Yes | No | App functionality | No |
| Device identifiers (push token) | Yes | No | App functionality (notifications) | No |

All data is encrypted in transit (HTTPS/WSS).

## Babana (`cm.babana.client`)

Foreground location only (`ACCESS_FINE_LOCATION`), so no special declaration is needed.

### Data safety (client)

| Data | Collected | Shared | Purpose | Optional |
|---|---|---|---|---|
| Precise location | Yes | No | App functionality (pickup point, ride tracking) | No |
| Phone number | Yes | No | Account management (OTP sign-in) | No |
| Name | Yes | No | Account management | Yes |
| Device identifiers (push token) | Yes | No | App functionality (notifications) | No |

Searches typed in the app are sent to Google Places / Geocoding to resolve addresses.

## Both apps — App access (sign-in details)

> Sign-in uses a phone number and a one-time code. Test environment: phone +237 699 450 102
> (passenger app) or +237 690 110 201 (driver app), code 000000.

These accounts only work against the dev server (`api.babana.dev`), the server the current
bundles point to.
