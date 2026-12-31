# Where the place of an ambulance comes from

A comparison for stage E of [PILOT_READINESS.md](PILOT_READINESS.md). **Nothing is built or ordered.** Facts were looked up on 2026-12-31. No phone app or tracker was tried.

**The problem (H11).** Today a driver shares the place from a web page. It stops when the phone locks, the page closes or another app opens.

**Recommendation: a tracker in the vehicle for the shadow pilot. A phone app later, in stage G**, because drivers then have to receive and accept calls, and no tracker can do that.

| | Tracker in the vehicle | App on the driver's phone |
|---|---|---|
| Works with a locked or empty phone | Yes, it has the power of the vehicle | Locked: yes, with a permanent notification. Empty: no |
| What the crew has to do | Nothing | Install it, allow the location all the time, start it on every shift |
| Follows | The vehicle | A person, also outside work if they forget to stop. More questions for the lawyer |
| Receives and accepts calls | No | Yes, in stage G |
| How often | Set in the device. Second-hand sources on India's standard AIS 140 say every 5 seconds to 10 minutes | Every few seconds |
| Cost | Sellers name about ₹4,000 to ₹18,000 per vehicle, and ₹1,000 to ₹2,500 a year. **Get a written offer** | No device. Work to build it and to keep up with new Android versions. iPhones need a Mac and Apple's yearly fee |
| Depends on | The hospital, and the seller's data feed | Google's rules, and the battery settings of each phone brand |
| Can it be there already? | Perhaps. Several sellers say that ambulances need one. **Ask the hospital, and check the rule in Karnataka** | No |

Sources for prices and the standard are sellers' pages ([1](https://blog.fleetx.ai/blog-ais-140-gps-device-price-in-india-2026/), [2](https://watsoo.com/blog/commercial-vehicle-tracking-system-india/), [3](https://safartrak.com/blog/ais-140-gps-device-price-india),
[4](https://rollr.io/blog/definitive-guide-ais-140-gps-device-manufacturers/)). They disagree with each other. The official text could not be opened.

## If you choose the tracker

The server gets one new door for a feed, with its own secret, that turns each message into the reading the engine already checks. Two ways to fill it:

1. **The seller's feed**, if the hospital has trackers. We need its documentation.
2. **[Traccar](https://www.traccar.org/devices/)**, a free server (Apache licence) that understands many devices, some of Indian makers too, and can
   [send each place on](https://www.traccar.org/configuration-file/) as JSON. It is one more server to rent and look after.

What has to change in GoldenHour, from reading the code:

- Today a place comes from a driver's login. A tracker belongs to a vehicle, so an admin has to connect the two.
- A phone sends every 2 seconds, and after 30 seconds of silence its ambulance counts as lost. Three good readings in a row finish a step. A tracker that
  reports every 10 seconds fits. One that reports every minute does not: arrivals would be noticed minutes late.
- A reading older than 15 seconds is refused. Trackers send stored places after a gap, so those have to be left out.
- Many trackers give no accuracy in metres. "Unknown" must not count as "exact".
- Without a driver's login, somebody else has to say which ambulances are on duty.

**Ask the hospital or seller:** Which device is in each ambulance? How often does it report while driving, and can that be 10 seconds or less? Can the places be sent to our server too, live, and in which format?
Who owns the data? What does it cost?

## If you choose the app

- Capacitor (MIT licence) can wrap the page we have. Two free plugins for the location were updated this month:
  [community](https://github.com/capacitor-community/background-geolocation) (MIT) and [Capgo](https://github.com/Cap-go/capacitor-background-geolocation) (MPL 2.0). Each would be a new dependency.
- Their guides warn that Android slows down requests of the page after 5 minutes in the background. So the places must be sent by native code, not by our page.
- In the Play Store, [Google has to approve](https://support.google.com/googleplay/android-developer/answer/9799150?hl=en) location in the background, with a form and a video. A
  [private app](https://support.google.com/googleplay/work/answer/6145139?hl=en) for one organisation is possible if it manages its phones. From 2027, [Android also expects a verified developer](https://developer.android.com/developer-verification) for apps from outside the store.

## Either way

It has to be tried in a real vehicle, with a written protocol: a locked phone, a tunnel or basement, no network for five minutes, a flat battery, a full shift. Only that closes H11.
