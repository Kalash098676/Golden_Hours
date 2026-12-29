# Pitch and demo

## 30-second pitch

"Everyone builds green corridors for ambulances, and Bengaluru already has them. We asked what actually saves
time. We simulated 400 patients on the real roads of Indiranagar. Green lights saved 23 seconds per trip. Better
waiting spots saved 57. Both together saved 76. We also measured what green lights cost other drivers: 10 seconds of
warning saves almost as much as 30, and holds others up far less. GoldenHour lets a city test where ambulances
should wait, and which settings to use, before it touches a real signal."

## 2-minute demo

**Before you start:** open the home page in one tab. In a second tab open the live demo, choose **Explore on my
own** and wait until the map has loaded. It opens on the **Coverage** tab. It needs no login. Press **Reset** just before you begin.

| Time | Do | Say |
|---|---|---|
| 0:00 | Home page, first screen | "An ambulance loses time before it meets a single red light, because it starts too far away. The roads here are real, from OpenStreetMap. The traffic, ambulances and patients are simulated." |
| 0:15 | Demo tab, **Coverage** (already open) | "Light roads are more than 4 minutes from a free ambulance. The whole east side is badly covered." |
| 0:30 | **Show planned spots** | "Same six ambulances, better spots. Read the table: more roads are under 2 minutes. We search backwards from many possible patients, add the best spot six times, then swap spots while it helps." |
| 0:50 | **Dispatch**, then **Random emergency** until "Close the gap" appears. Click **Move** | "Now some ambulances are busy, and that leaves a gap. The system suggests one move, only if it shortens the average drive by at least 15 seconds. The dispatcher decides." |
| 1:10 | Point at an ambulance with a patient and the lights ahead of it | "Lights turn green ahead of it, but always through yellow and all-red. Only critical patients get this. For serious ones a green just stays on longer, and normal ones get no help. An ambulance that only changes its waiting spot gets no green lights." |
| 1:25 | Home page, menu: **Results** | "Same 400 patients, four times. Green lights save 23 seconds, waiting spots 57, both 76. These patients were not used to choose the spots." |
| 1:40 | Point at the "10 s" card. Then open **About** and "How this differs" near its end | "Bengaluru's system switches the signals. We are the layer that tests where to wait and which settings to use. Next step: watch a real GPS feed and only make suggestions." |

With 90 more seconds, use **Play the story**: a cardiac call, a traffic jam, a reroute and two ambulances at one junction.
Then the same call plays again from the planned spots. Say honestly: "This story is arranged, and this patient gains more than
average, mostly because the ambulance misses the jam. The average of 400 patients is below it: 76 seconds."

**Optional, with a login:** on the live map choose **Dispatch**, then **Invite a phone**, and open the link on a phone. Walk
around with it outside. Say: "This is a real phone. It sends how it moves, not where it is, and nothing is saved." Try it
at the venue first, because GPS is poor inside buildings.

**If something goes wrong**

- No internet: a demo that is already loaded keeps running. Its map needs no map service.
- No "Close the gap": add another emergency. It appears only when moving an ambulance is worth it.
- The demo looks stuck: press **Reset**.

## Hard questions

**1. Bengaluru already has ambulance signal priority. Why build this?**
Yes, B-ATCS with ePath. We do not compete with it. It switches signals. We test where ambulances should wait and how
early a light should turn green. The published case study we read does not describe either of those, but the city may do more.

**2. Is any of this real data?**
Roads, one-way rules, signal locations and hospital names are real, from OpenStreetMap. Traffic, calls, ambulances,
signal timings and beds are simulated. So we claim a result about the simulation, not about Bengaluru.

**3. Real ambulances do not wait at red. Is your baseline unfair?**
We tested that too. Against a crew that slows down and passes red carefully, green lights save only 7 seconds, not 25.
Waiting spots still save 55. The corridor's other benefit is safety: those crews pass 1.2 red lights per trip, and with
the corridor none.

**4. Were your starting spots just bad?**
Partly, yes. They were random, and worse than average. Against the average of 20 random layouts, planned spots alone save
42 seconds instead of 57, and both together 61 instead of 76. Parking at the hospitals gives the same 42.

**5. Who loses?**
With both together, 117 of 400 patients had a slower trip, because an ambulance moved away from them. The average and the slowest
10% improve: 9 of 10 trips now take under 529 seconds instead of 707. A city must decide if that trade is fair.

**6. Moving ambulances around is a known idea. What is new?**
True, there is a lot of research on it. We compare it with green lights for the same patients on the same roads, include
the cost to other drivers, and let anyone try it in a browser.

**7. What do green lights cost everyone else?**
With 10 seconds of warning, all other drivers together wait about 18 seconds longer per ambulance trip. With 30 seconds it is 89.
The queues use assumed traffic. With 10% more traffic the recommendation stays 10 seconds.

**8. What happens if GPS fails, or two ambulances want the same junction?**
Two ambulances already work: higher severity goes first, then a patient on board, then earlier arrival, and the reason is
logged. GPS failure is only a plan, because no signal here depends on GPS. A phone on our live
map that goes silent disappears after 30 seconds, but it is only shown. In a pilot the request would end, the signal would return to
its normal cycle, and police could always take over by hand.
