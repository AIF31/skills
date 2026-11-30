# Traffic light demo: study guide

A synthetic sample pack: a two-road traffic-light controller on an FPGA board, prepared for a 5-minute project defense. The numbers are made up but consistent; they exist to exercise the skill's scripts.

## 1. The defense in 5 minutes

| Time | Stop | Do | Predict | Explain | Show |
|---|---|---|---|---|---|
| 0:00 | What it does | Power the board; the north-south green is on | Which light comes next, and after how long? | Six phases in a fixed loop, 24 s per cycle | light fsm.png |
| 1:00 | The state machine | Point at each state on the figure | How many states, and why two all-red ones? | One state per phase; the all-red states clear the crossing in each direction | light fsm.png |
| 2:00 | The 1 Hz tick | Show the counter in the code | How many bits does a 1 Hz tick from 100 MHz need? | 100,000,000 cycles per tick needs 27 bits | section 4 |
| 3:00 | The pedestrian button | Press the button during a green | Does the green end at once? | No: the request shortens the green to 3 s, through a 2FF synchronizer and a 20 ms debouncer | blocks.png |
| 4:00 | Resources and timing | Open the reports | Is 100 MHz easy for this design? | Yes: the worst path is 3.9 ns, slack +6.1 ns | section 7 |

Top must-answer questions: why two all-red states, how the tick is made, why the button needs two flip-flops. If the board fails, run the simulation waveform instead and narrate the same stops.

## 2. What it does

Two roads cross. The controller cycles through six light phases: north-south green for 8 s, yellow for 3 s, all red for 1 s, then the same for east-west. A full cycle takes 24 s. A pedestrian button shortens the current green to 3 s.

Likely questions:

- *What happens after reset?* The light FSM starts in NS_GREEN, with the tick counter at zero. <!-- id=after-reset priority=likely kind=recall -->
- *Why a fixed loop instead of sensors?* The brief asked for a timed controller; sensors would add inputs but not change the state machine's shape. <!-- id=why-fixed-loop priority=if-asked kind=why -->

## 3. The state machine

![[light fsm.png]]

The light FSM has six states, one per phase: NS_GREEN, NS_YELLOW, ALL_RED_1, EW_GREEN, EW_YELLOW and ALL_RED_2. Each state holds a seconds counter and leaves when it reaches the phase time.

| State | Lights | Leaves after |
|---|---|---|
| NS_GREEN | NS green, EW red | 8 s, or 3 s after a request |
| NS_YELLOW | NS yellow, EW red | 3 s |
| ALL_RED_1 | all red | 1 s |
| EW_GREEN | EW green, NS red | 8 s, or 3 s after a request |
| EW_YELLOW | EW yellow, NS red | 3 s |
| ALL_RED_2 | all red | 1 s |

Likely questions:

- *Why two all-red states and not one?* After either yellow the crossing must clear before the other road goes green; two states keep the next direction unambiguous. <!-- id=two-all-red priority=must kind=why -->
- *Moore or Mealy?* Moore: the lights depend only on the state. <!-- id=moore-mealy priority=likely kind=recall -->
- *Name the states in order.* NS_GREEN, NS_YELLOW, ALL_RED_1, EW_GREEN, EW_YELLOW, ALL_RED_2, then back to NS_GREEN. <!-- id=states-in-order priority=must kind=recall -->

## 4. Timing: the 1 Hz tick

The board clock is 100 MHz, so one period is $T = 1/f = 10$ ns. A counter makes a one-cycle enable pulse once per second: it counts $f_{clk}/f_{tick} = 10^8$ cycles, which needs $\lceil \log_2 10^8 \rceil = 27$ bits. The FSM only moves on that pulse, so everything stays on one clock.

> [!tip]- Why an enable and not a slow clock?
> A divided clock would need its own clock buffer and timing analysis. An enable keeps one clock domain; see [[Clock domains|clock domains]].

Likely questions:

- *How many bits for the tick counter?* 27 bits: $2^{26} < 10^8 \le 2^{27}$. <!-- id=tick-bits priority=must kind=compute -->
- *Why not divide the clock?* An enable keeps a single clock domain and a single timing analysis. <!-- id=enable-not-clock priority=likely kind=why -->

## 5. Inputs: the pedestrian button

![Blocks](figures/blocks.png)

The button is asynchronous to the clock. Two flip-flops in series give the first one a full cycle to settle if it goes metastable. A debouncer samples the synchronized signal every 10 ms and accepts a change after two equal samples, so a press must be stable for 20 ms.

Likely questions:

- *Why two flip-flops on the button?* The first can go metastable when the input changes near the clock edge; the second samples it a cycle later, once settled. <!-- id=two-ff priority=must kind=why -->
- *What if the button is pressed during a yellow?* The request waits for the next green, which is then shortened to 3 s. <!-- id=press-in-yellow priority=likely kind=predict -->

## 6. The countdown display

Two 7-segment digits show the seconds left in the phase. They share the segment pins: the scan lights one digit for 1 ms, then the other, so each digit refreshes at 500 Hz.

Likely questions:

- *Why does the display not flicker?* Each digit refreshes at 500 Hz, far above what the eye can see. <!-- id=no-flicker priority=likely kind=why -->

## 7. Resources and timing

The design uses 212 LUTs and 98 flip-flops. At 100 MHz the worst path is 3.9 ns (the tick counter's compare), leaving +6.1 ns of slack.

Likely questions:

- *Is the timing tight?* No: the worst path is 3.9 ns of the 10 ns period. <!-- id=timing-tight priority=likely kind=recall -->
