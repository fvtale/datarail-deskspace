/* The mock file system on the RailOS desktop. Nothing here touches a real disk.
 *
 * A node is { name, kind, ... }: kind is "dir", "file" (text), "app" (opens a
 * program), "drive" or "bin". Folders may be built when opened, so My
 * Documents\Board lists whatever is pinned to the board right now and A:\ only
 * has a disk in it once the floppy is unlocked. */

const dir = (name, children, extra = {}) => ({ name, kind: "dir", children, ...extra });
const file = (name, text, extra = {}) => ({ name, kind: "file", text, ...extra });
const app = (name, opens) => ({ name, kind: "app", opens });

const README = `Welcome to RailOS 95.

This computer has no account, no telemetry and no update that
reboots it during your presentation.

  DEEP CORE      pinball. Space or down arrow launches, Z and /
                 flip. F2 starts a new game.
  railterm       the terminal. It talks to your datarail storage.
  My Computer    have a look around. Mind the Recycle Bin.

Nothing on this disk is real, except the notes on your board.`;

const SYSTEM_INI = `[boot]
shell=desk.exe
telemetry=off
bloatware=0
assistant=none   ; nobody asked for the paperclip

[growth]
dark_patterns=0
engagement_target=whatever you feel like`;

const AUTOEXEC = `@ECHO OFF
SET TRACKING=NONE
SET ADS=NONE
SET PATH=C:\\RAILOS;C:\\PROGRAM FILES\\RAILTERM
REM if you are reading this, you are the IT department now`;

const ROADMAP = `NOT A ROADMAP

Q1  build the thing
Q2  use the thing
Q3  fix the thing
Q4  go outside

Revisions: none. Stakeholders: also none.`;

const MIXTAPE = `NYC 3AM (side A)

1. Q train, Manhattan Bridge, windows open
2. bodega cat refuses to move
3. somebody's car alarm, 4/4
4. rain on a fire escape

side B is just the radiator`;

const FLOPPY = `UNKNOWN.TXT

if found, this disk belongs to nobody.
it was in a drawer with three dead pens and a key to nothing.

the label said "DO NOT", and then the pen ran out.`;

export function createFileSystem(ctx) {
  const unlocked = (id) => ctx.catalog.items.some((item) => item.id === id && ctx.isUnlocked(item));
  const stamp = (at) => new Date(at).toLocaleDateString(undefined, { month: "2-digit", day: "2-digit", year: "2-digit" });

  // Pinned notes, as text files named after their first words.
  const board = () => ctx.state.notes.map((note, i) => {
    const words = note.text.trim().split(/\s+/).slice(0, 3).join("_").replace(/[^a-z0-9_]/gi, "").slice(0, 16);
    return file(`${String(i + 1).padStart(2, "0")}_${(words || "NOTE").toUpperCase()}.TXT`, note.text, { date: stamp(note.at) });
  });

  const root = dir("My Computer", [
    {
      name: "3½ Floppy (A:)", kind: "drive", icon: "floppy",
      children: () => (unlocked("floppy") ? [file("UNKNOWN.TXT", FLOPPY)] : null),
      notReady: "A:\\ is not accessible.\n\nThe device is not ready. There's no disk in the drive. (A floppy turns up once you read a file from storage in railterm.)",
    },
    dir("Local Disk (C:)", [
      dir("RAILOS", [file("SYSTEM.INI", SYSTEM_INI), file("AUTOEXEC.BAT", AUTOEXEC), file("CONFIG.SYS", "DEVICE=DESK.SYS\nFILES=40\nBUFFERS=PLENTY")]),
      dir("PROGRAM FILES", [
        dir("DEEPCORE", [
          app("DEEPCORE.EXE", "pinball"),
          { name: "HISCORE.TXT", kind: "file", text: () => `DEEP CORE high score\n\n${(ctx.state.pinball?.high || 0).toLocaleString()}\n\nbeat it.` },
        ]),
        dir("RAILTERM", [app("RAILTERM.EXE", "railterm"), file("MANUAL.TXT", "type help.\n\nthat's the manual.")]),
      ]),
      dir("MY DOCUMENTS", [
        dir("BOARD", board),
        file("NOT_A_ROADMAP.TXT", ROADMAP),
        { name: "MIXTAPE.TXT", kind: "file", text: () => (unlocked("cassette") ? MIXTAPE : "This file is locked.\n\nIt opens between midnight and 4 a.m.") },
        file("PASSWORDS.TXT", "nice try."),
        file("RESUME_FINAL_FINAL2.DOC", "This document was saved in a format that no longer exists.\n\nSo was the job."),
      ]),
      dir("TEMP", [file("~MEETING.TMP", "This meeting could have been this file.\nIt was. You're welcome.")]),
      file("README.TXT", README),
    ], { kind: "drive", icon: "disk" }),
    {
      name: "Storage on datarail (S:)", kind: "drive", icon: "network",
      opens: "storage",
    },
    { name: "Recycle Bin", kind: "bin" },
  ], { icon: "computer" });

  const recycleBin = dir("Recycle Bin", [
    file("Q3_ROADMAP.PPT", "This file is in the Recycle Bin.\n\nIt can stay there."),
    file("GROWTH_HACKS.DOC", "This file is in the Recycle Bin.\n\nIt was never going to work."),
    file("KPI_DASHBOARD.XLS", "This file is in the Recycle Bin.\n\nNobody has missed it."),
  ], { icon: "bin" });

  /* The children of a folder, or null when it can't be opened. */
  function list(node) {
    if (node.kind === "bin") return recycleBin.children;
    const kids = typeof node.children === "function" ? node.children() : node.children;
    return kids || null;
  }

  const textOf = (node) => (typeof node.text === "function" ? node.text() : node.text);

  return {
    root,
    recycleBin,
    list,
    textOf,
    documents: root.children[1].children[3],
    readme: root.children[1].children[4],
  };
}
