# 2-minute demo script

**Before you start**

- Start the backend and frontend, and log in as `admin` in one window.
- Log in as `driver1` in a private window.
- Set the simulation to 5x. Run one race and finish one trip, so Analytics has data.
- Practise once with a timer. Use seed 6 for the race, so it looks the same every time.

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the home page, then the live map | "GoldenHour simulates a green corridor for ambulances in Indiranagar. The roads and signal locations are real, from OpenStreetMap. Everything that moves is simulated, and the server runs the whole simulation." |
| 0:15 | Click the map, add a critical cardiac emergency, then click its ambulance in the list to follow it | "The server picks the available ambulance with the lowest road travel time. It does that with one search backwards from the patient, instead of one search per ambulance." |
| 0:35 | Point at a signal on the route | "When the ambulance is under 30 seconds away, the junction gets a request. It still goes through yellow and all-red first. If two ambulances want different greens, severity decides first, and the reason is logged." |
| 0:55 | Traffic tab: add congestion on the route | "An admin can add a traffic jam. The ambulance changes route only if that saves over 20 seconds and over 10 percent, so it does not keep switching." |
| 1:10 | Open Race, place a patient, seed 6, 30x | "This is the same trip twice. Route, traffic, start time and seed are equal, so only the signals differ. The normal side waits at every red, which may overstate the saving." |
| 1:35 | Open Analytics | "These are averages from saved trips. A random forest predicts the traffic. It beat the historical average, but only on simulated data, so I make no claim about real roads." |
| 1:50 | Show the driver window | "A driver sees only their own ambulance and job. The server filters every message by role, so this is not just hidden in the interface." |

**If something goes wrong**

- Offline: the server reconnects by itself. Refresh if it takes over 10 seconds.
- No time saved in the race: say so. Some trips meet no red lights, and that is an honest result.
- No map background: the tiles need internet, but the simulation does not.
