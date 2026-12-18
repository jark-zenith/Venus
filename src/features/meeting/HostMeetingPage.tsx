import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Container, PageHeader } from "@/components/ui";
import { DEFAULT_CAPACITY, MAX_CAPACITY, MIN_CAPACITY, clampCapacity, fitGuests } from "./layout";
import { MeetingRoomScene, type SceneAttendee } from "./roomScene";

interface Guest {
  id: string;
  name: string;
  color: string;
  handRaised: boolean;
}

const HOST_ID = "host";
const GUEST_NAMES = [
  "Amina", "Kofi", "Wanjiru", "Tunde", "Zawadi", "Ibrahim", "Naledi", "Samuel", "Achieng", "Yusuf",
  "Thandi", "Daniel", "Esther", "Mohammed", "Lerato", "Peter", "Njeri", "Chidi", "Sipho", "Grace",
];
const GUEST_COLORS = ["#4f7cff", "#2fb88a", "#e8b04a", "#e0676b", "#a478e8", "#3fb6d6", "#d98b3a", "#7ac04a"];

let guestCounter = 0;
function newGuest(existing: Guest[]): Guest {
  guestCounter += 1;
  const used = new Set(existing.map((g) => g.name));
  const name = GUEST_NAMES.find((n) => !used.has(n)) ?? `Guest ${guestCounter}`;
  return {
    id: `guest-${guestCounter}`,
    name,
    color: GUEST_COLORS[guestCounter % GUEST_COLORS.length],
    handRaised: false,
  };
}

export default function HostMeetingPage() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MeetingRoomScene | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY);
  const [guests, setGuests] = useState<Guest[]>(() => [newGuest([]), newGuest([])]);
  const [micOn, setMicOn] = useState(true);
  const [hostHand, setHostHand] = useState(false);
  const [speakerId, setSpeakerId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Build the three.js room once, and tear it down on leave.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    try {
      sceneRef.current = new MeetingRoomScene(mount);
    } catch {
      setWebglError("This device cannot show the 3D room. Try another browser, or turn on hardware acceleration.");
    }
    return () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const attendees = useMemo<SceneAttendee[]>(() => {
    const host: SceneAttendee = {
      id: HOST_ID,
      name: "You",
      color: "#e8b04a",
      seat: 0,
      isHost: true,
      speaking: micOn && speakerId === HOST_ID,
      handRaised: hostHand,
    };
    const others = guests.map((g, i) => ({
      id: g.id,
      name: g.name,
      color: g.color,
      seat: i + 1,
      isHost: false,
      speaking: speakerId === g.id,
      handRaised: g.handRaised,
    }));
    return [host, ...others];
  }, [guests, micOn, speakerId, hostHand]);

  // Push the latest capacity and people into the scene.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setCapacity(capacity);
    scene.setPeople(attendees);
  }, [capacity, attendees]);

  // Simulated activity: someone speaks now and then, and guests occasionally raise a hand.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const candidates = [...(micOn ? [HOST_ID] : []), ...guests.map((g) => g.id)];
      setSpeakerId(candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null);
      if (guests.length && Math.random() < 0.25) {
        const target = guests[Math.floor(Math.random() * guests.length)];
        setGuests((list) => list.map((g) => (g.id === target.id ? { ...g, handRaised: !g.handRaised } : g)));
      }
    }, 2600);
    return () => window.clearInterval(timer);
  }, [guests, micOn]);

  const seatsFree = Math.max(0, capacity - 1 - guests.length);

  function changeCapacity(value: number) {
    const next = clampCapacity(value);
    setCapacity(next);
    const { kept, removed } = fitGuests(guests, next);
    if (removed.length) {
      setGuests(kept);
      setNotice(`Capacity is now ${next}. ${removed.length} guest${removed.length === 1 ? " was" : "s were"} asked to leave to fit the room.`);
    } else {
      setNotice(null);
    }
  }

  function invite() {
    if (seatsFree <= 0) {
      setNotice(`The room is full at ${capacity} people. Raise the capacity to invite more.`);
      return;
    }
    setGuests((list) => [...list, newGuest(list)]);
    setNotice(null);
  }

  function removeLast() {
    setGuests((list) => list.slice(0, -1));
    setNotice(null);
  }

  function resetRoom() {
    setGuests([]);
    setHostHand(false);
    setMicOn(true);
    setSpeakerId(null);
    setNotice(null);
  }

  const occupied = guests.length + 1;

  return (
    <Container className="py-10 sm:py-14">
      <PageHeader
        eyebrow="Venus meeting room"
        title="Host a meeting"
        description="A single low-poly boardroom for up to 20 people. As host you choose how many seats the room has, and you can invite or remove guests while you talk."
        actions={<Badge tone="success">Live preview</Badge>}
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden p-0">
          <div className="relative h-[min(62vh,560px)] min-h-[360px] w-full bg-[#0d1017]">
            <div ref={mountRef} className="absolute inset-0" aria-label="3D meeting room" role="img" />
            {webglError ? (
              <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-mut">{webglError}</div>
            ) : null}
            <div className="pointer-events-none absolute left-4 top-4 rounded-full bg-black/55 px-3 py-1 text-xs font-semibold text-white">
              {occupied} of {capacity} seats in use
            </div>
          </div>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 border-t border-line">
            <p className="text-sm text-mut">Drag to look around. Scroll to zoom.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={micOn ? "secondary" : "danger"} onClick={() => setMicOn((v) => !v)}>
                {micOn ? "Mute mic" : "Unmute mic"}
              </Button>
              <Button size="sm" variant={hostHand ? "primary" : "secondary"} onClick={() => setHostHand((v) => !v)}>
                {hostHand ? "Lower hand" : "Raise hand"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Room capacity</CardTitle>
                <CardDescription>Host only. Between {MIN_CAPACITY} and {MAX_CAPACITY} people, including you.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex items-end justify-between">
                <span className="text-4xl font-bold tracking-tight text-ink">{capacity}</span>
                <span className="text-sm text-mut">max {MAX_CAPACITY}</span>
              </div>
              <input
                type="range"
                min={MIN_CAPACITY}
                max={MAX_CAPACITY}
                step={1}
                value={capacity}
                onChange={(e) => changeCapacity(Number(e.target.value))}
                aria-label="Room capacity"
                className="w-full accent-[var(--color-acc-strong,#e8b04a)]"
              />
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => changeCapacity(capacity - 1)} disabled={capacity <= MIN_CAPACITY}>
                  −1 seat
                </Button>
                <Button size="sm" variant="secondary" onClick={() => changeCapacity(capacity + 1)} disabled={capacity >= MAX_CAPACITY}>
                  +1 seat
                </Button>
              </div>
              {notice ? (
                <p role="status" className="rounded-xl bg-acc-soft px-3 py-2 text-sm text-ink">
                  {notice}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Guests</CardTitle>
                <CardDescription>{seatsFree} seat{seatsFree === 1 ? "" : "s"} free</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <ul className="grid gap-2 text-sm">
                <li className="flex items-center justify-between rounded-xl bg-card px-3 py-2">
                  <span className="font-semibold text-ink">You (host)</span>
                  <span className="text-mut">{micOn ? "Mic on" : "Muted"}{hostHand ? " · hand up" : ""}</span>
                </li>
                {guests.map((g) => (
                  <li key={g.id} className="flex items-center justify-between rounded-xl px-3 py-2">
                    <span className="flex items-center gap-2 text-ink">
                      <span className="inline-block size-2.5 rounded-full" style={{ background: g.color }} aria-hidden="true" />
                      {g.name}
                    </span>
                    <span className="text-mut">
                      {speakerId === g.id ? "Speaking" : g.handRaised ? "Hand up" : "Listening"}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Button size="sm" onClick={invite} disabled={seatsFree <= 0}>
                  Invite guest
                </Button>
                <Button size="sm" variant="secondary" onClick={removeLast} disabled={!guests.length}>
                  Remove last
                </Button>
                <Button size="sm" variant="ghost" onClick={resetRoom}>
                  Reset
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <p className="mt-6 text-xs text-mut">
        This is a single-browser preview. Guests are simulated, so nobody else joins over the network yet.
      </p>
    </Container>
  );
}
