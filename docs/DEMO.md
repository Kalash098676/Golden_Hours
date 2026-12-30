# Pitch and demo

## 30-second pitch

"GoldenHour simulates ambulances for private hospitals that run their own. It shows where ambulances should wait, which
patient is coming and how urgent it is. The crew sets the patient's condition with one tap, and each patient gets only as
much signal priority as they need. For 400 simulated patients on the real roads of Indiranagar, better waiting spots saved
57 seconds per trip, green lights 23, and both together 76. We start with hospitals. City traffic police are a later partner."

**Who it is for:** private hospitals with their own ambulances. They can decide alone where their ambulances wait, and they already
know their drivers. Real signals belong to the city, so traffic police come later, after a trial that only makes suggestions.
[The steps of such a trial](../README.md#path-to-a-real-pilot) are in the README.

## 2-minute demo

You need a laptop and, if possible, a phone. Without a phone, open the driver page in another tab: each tab keeps its own login.

**The day before**

1. Register a test hospital with the specialty **trauma** and one ambulance **at the same junction as the hospital**. Then its patients
   come to it and not to another hospital. Approve it as `admin`, log in as the hospital and add a driver.
2. Practise the whole demo once, and record it as a video. That is your last backup.

**10 minutes before**

1. Open the website, so that the server wakes up. After a quiet time this can take about a minute.
2. Laptop, tab 1: **Live simulation**, then **Explore on my own**. It opens on **Coverage**. Press **Reset** just before you begin.
3. Laptop, tab 2: log in as the hospital.
4. Phone: log in as the driver. Confirm the ambulance, choose **Use demo mode** and go on duty.
5. The driver must have no job. A practice trip needs 3 minutes at the patient and then the drive. An admin can set the live map to 10x to
   finish it sooner. Set it back to 1x.

| Time | Do | Say |
|---|---|---|
| 0:00 | Tab 1, **Coverage** | "This is Indiranagar. The roads are real, and the ambulances, patients and traffic are simulated. Light roads are more than 4 minutes from a free ambulance." |
| 0:15 | **Show planned spots** | "Same six ambulances, better waiting spots. For 400 simulated patients this alone saved 57 seconds per trip. Green lights saved 23, and both together 76." |
| 0:35 | Phone: **Start a trip for a patient**, **Accident**, **Critical**, **Heavy bleeding** | "Now I am the driver, and I have found a patient. Critical needs a reason, and the choice is saved with my username. Now I get a full green corridor." |
| 0:55 | Tab 2, the red box and the list | "The hospital sees it within seconds: what happened, how urgent it is, and when the patient arrives. It can prepare before the ambulance is at the door." |
| 1:10 | Phone: **Normal**. Then tab 2 | "The patient is better than I thought. One tap, and the signals go back to their usual cycle. The hospital sees that too." |
| 1:25 | Tab 2, **Severity log** and **Drivers** | "Every decision is in the log. The hospital also sees how often each driver chose Critical. That is information, not proof of misuse." |
| 1:40 | Solution page, the three severity cards | "Priority has a price. A critical trip saves 25 seconds, and all other drivers together wait about 18 seconds longer. So each patient gets only as much as they need." |
| 1:50 | Stay there | "This is a simulation, not proof from real roads. Our next step is one private hospital with its own ambulances. City traffic police come later." |

## If the server or the internet is slow

| Problem | What to do |
|---|---|
| The website opens, but the login does not | The server is waking up. Start with the backup demo below. It needs no server. |
| The phone says **No connection** | The page connects again by itself. Go on with tab 1, or use the phone's mobile data. |
| The server does not come back | Use the backup demo for the whole talk. |
| No internet | A live simulation that is already open keeps running, so never close or reload that tab. You can also run it from the laptop, see below. |
| Nothing works | Play your recorded video, or show the pictures in the README. |

**The website from your laptop, without internet:** run this in `frontend` at home and once more at the venue. Then open
`http://localhost:4173/#/demo`. The public pages and the live simulation work, but logins do not.

```powershell
npm run build
npm run preview
```

### Backup demo, without a server or a login

Open **Live simulation**, choose **Explore on my own** and press **Reset**. For the last two steps, have the home page open in a second tab.

| Time | Do | Say |
|---|---|---|
| 0:00 | Home page, first screen | "An ambulance loses time before it meets a single red light, because it starts too far away. The roads here are real, from OpenStreetMap. The traffic, ambulances and patients are simulated." |
| 0:15 | Demo tab, **Coverage** (already open) | "Light roads are more than 4 minutes from a free ambulance. The whole east side is badly covered." |
| 0:30 | **Show planned spots** | "Same six ambulances, better spots. Read the table: more roads are under 2 minutes. We search backwards from many possible patients, add the best spot six times, then swap spots while it helps." |
| 0:50 | **Dispatch**, then **Random emergency** until "Close the gap" appears. Click **Move** | "Now some ambulances are busy, and that leaves a gap. The system suggests one move, only if it shortens the average drive by at least 15 seconds. The dispatcher decides." |
| 1:10 | Point at an ambulance with a patient and the lights ahead of it | "Lights turn green ahead of it, but always through yellow and all-red. Only critical patients get this. For serious ones a green just stays on longer, and normal ones get no help. An ambulance that only changes its waiting spot gets no green lights." |
| 1:25 | Menu: **Results** | "Same 400 patients, four times. Green lights save 23 seconds, waiting spots 57, both 76. These patients were not used to choose the spots." |
| 1:40 | Point at the "10 s" card. Then open **About** and "How this differs" under **More details** | "Bengaluru's system switches the signals. We are the layer that tests where to wait and which settings to use. Next step: watch a real GPS feed and only make suggestions." |

With 90 more seconds, use **Play the story**: a cardiac call, a traffic jam, a reroute and two ambulances at one junction.
Then the same call plays again from the planned spots. Say honestly: "This story is arranged, and this patient gains more than
average, mostly because the ambulance misses the jam. The average of 400 patients is below it: 76 seconds."

**Optional, with a login:** on the live map choose **Dispatch**, then **Invite a phone**, and open the link on a phone. Walk
around with it outside. Say: "This is a real phone. It sends how it moves, not where it is, and nothing is saved." Try it
at the venue first, because GPS is poor inside buildings.

**If something goes wrong here:** no "Close the gap" means that moving an ambulance is not worth it yet, so add another emergency. If
the simulation looks stuck, press **Reset**.

## Hard questions

**1. What if a driver always chooses Critical?**
Nothing stops it at that moment, on purpose: software should not overrule a crew that is with the patient. But raising a patient to
Critical needs a reason, every choice is saved with the username, and the hospital sees how often each driver chose Critical in the last 30
days. That is a reason to talk to the driver, not proof of misuse. We do not detect misuse automatically. If every patient were
Critical, each trip would hold up all other drivers together by about 18 seconds, instead of 7 for a serious and 0 for a normal patient.

**2. Bengaluru already has signal priority, so why this?**
Yes, B-ATCS with ePath, and we do not replace it. It switches real signals, and we do not. We look at what a hospital can decide itself:
where its ambulances wait, and what it knows before the patient arrives. In our simulation, waiting spots saved more than green lights.
The published case study we read does not describe waiting spots, but the city may do more. Traffic police would be a later partner.

**3. Is the data real?**
Partly. Roads, one-way rules, signal locations and hospital names are real, from OpenStreetMap. Traffic, calls, ambulances, signal timings,
beds and specialties are made up. So we claim a result about the simulation, not about Bengaluru. A trial would need a hospital's past calls.

**4. Who waits longer because of this?**
Two groups. **Other patients:** with both ideas together, 117 of 400 had a slower trip, because an ambulance had moved away from them. The
average still improves, and 9 of 10 trips take under 529 seconds instead of 707. **Other drivers:** all of them together wait about 18
seconds longer for a critical trip, 7 for a serious one and 0 for a normal one. That uses assumed traffic. Whether it is fair is a
decision for people, not for software.

**5. Real ambulances do not wait at red. Is your baseline unfair?**
We tested that too. Against a crew that slows down and passes red carefully, green lights save only 7 seconds, not 25.
Waiting spots still save 55. The corridor's other benefit is safety: those crews pass 1.2 red lights per trip, and with
the corridor none.

**6. Were your starting spots just bad?**
Partly, yes. They were random, and worse than average. Against the average of 20 random layouts, planned spots alone save
42 seconds instead of 57, and both together 61 instead of 76. Parking at the hospitals gives the same 42.

**7. Moving ambulances around is a known idea. What is new?**
True, there is a lot of research on it. We compare it with green lights for the same patients on the same roads, include
the cost to other drivers, and let anyone try it in a browser.

**8. Why do lights turn green only 10 seconds early?**
Because more costs others a lot and helps almost nobody. With 30 seconds of warning the ambulance saves almost nothing more, but all other
drivers together wait 89 seconds longer instead of 18. With 10% more traffic the recommendation stays 10 seconds.

**9. What happens if GPS fails, or two ambulances want the same junction?**
If a driver's phone is silent for 30 seconds, signals stop helping that ambulance, it gets no new calls, and the driver sees a warning. For two
ambulances, the higher severity goes first, then a patient on board, then the earlier arrival, and the reason is logged. All of this is
in the simulation. In a real trial, police could always take over by hand.

**10. How would this earn money?**
We have not tested that. The app shows demo plans by number of ambulances, but nothing is sold. First we need a hospital that wants a trial.
