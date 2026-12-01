# User guide

This guide covers presenting the deck, editing it, working with other editors, and exploring the brain model.

## Presenting

| Action                    | Keys                                     |
| ------------------------- | ---------------------------------------- |
| Next slide                | `→`, `Space`, `Page Down`, or swipe left |
| Previous slide            | `←`, `Page Up`, or swipe right           |
| Jump to section 1 to 9    | `1` to `9`                               |
| Enter or leave input mode | `I` to enter, `Esc` or **Done** to leave |

Presentation clickers that send `Page Up` and `Page Down` work without setup. A link can open a specific slide with
`?view=<slide-id>`.

## Editing

### Input mode

Select **Input mode** (bottom right, shown when the pointer moves) or press `I`, then enter the team password. A
sign-in lasts until the browser tab is closed. Reloading the tab keeps it, and a new tab asks again.

The tools appear in three rows:

1. **Sections:** switch sections with the tabs. Double-click a tab, or tap the open tab again, to rename it. Drag a
   tab, or focus it and press `Alt` + `←`/`→`, to reorder sections. **+ Section**, **Rename** and **Remove** sit
   beside the tabs.
2. **This slide:** move between the section's slides, add (**+**) or remove (**−**) slides, and set the slide's
   look (see below).
3. **Text:** add and edit text boxes, set their formatting, and see the save status. The clock icon opens the
   version history, the lock icon signs out, and **Done** returns to presenting.

**Hide tools** folds the rows into a single compact bar, and **Show tools** restores them. Drag the grip above the
tools, or any empty part of a toolbar, to move them; double-click or double-tap the grip to return them to the
bottom of the screen. Every control works with a mouse or on a touchscreen.

### Text boxes

| Task                  | Mouse                               | Touchscreen         |
| --------------------- | ----------------------------------- | ------------------- |
| Add a box             | **Text box**                        | **Text box**        |
| Move a box            | Drag it                             | Drag it             |
| Resize a box          | Drag a handle                       | Drag a handle       |
| Fit a box to its text | Double-click a handle               | Double-tap a handle |
| Edit text             | Double-click, or select and `Enter` | Tap a selected box  |
| Finish editing        | `Esc` or **Finish**                 | **Finish**          |
| Delete a box          | `Delete`, or the bin icon           | The bin icon        |

**Size** (Title, Heading, Body, Small) and **colour** behave like a word processor:

- with words selected, they change those words;
- with nothing selected while typing, they apply to what is typed next;
- with a box selected but not being edited, they change all of its text.

**Clear** and **Frosted** set the look of the whole box.

### Slide looks

Each slide has its own:

- **Brain** side (left or right). The slide's text moves to the opposite side.
- **Backdrop**: Blue, Lavender, Pink, Black, or Red & Green.
- **Cursor** effect: **Move away** (dots part around the cursor), **Ripple**, or **Off**.
- **Dots**: **Plain** or **Sparkle**.

A new slide starts with the look of the slide it was added from. **All slides** applies the current slide's look
to every slide in the section.

The **Red & Green** backdrop brings falling snow that settles over a few minutes: along the top of frosted boxes,
on the letters of clear boxes, and along the top of the toolbars. Snow never settles on the brain, melts while a
box is being edited, and clears when the backdrop changes.

## Collaborating

- **Changes are live.** Everyone viewing or editing the deck sees changes as they are saved.
- **Each part saves on its own.** Every section and every text box saves a moment after editing stops, so people
  editing different parts never interfere with each other.
- **The save badge** in the toolbar shows the current state:

  | Badge            | Meaning                                                                         |
  | ---------------- | ------------------------------------------------------------------------------- |
  | Saved            | Every change is saved                                                           |
  | Saving…          | A change is being saved                                                         |
  | Offline          | Changes are kept and saved automatically on reconnection                        |
  | Conflict         | Someone else changed the same thing; a choice is needed                         |
  | Edited elsewhere | Someone else changed the box being typed in; both versions are shown afterwards |
  | Not saved        | Saving failed; hover the badge for details                                      |
  | View only        | The deck is not connected to the cloud                                          |

- **No change overwrites another.** When two people change the same part, changes to different fields are combined
  automatically. When both changed the same field, the app shows both versions and offers **Reload theirs**,
  **Keep mine** or **Merge both**.
- **The box being typed in is never changed underneath its editor.** Remote edits to it wait until typing finishes.
- **Version history.** While the deck is being edited, a snapshot is saved about every five minutes. **Restore** in
  the version history brings a snapshot back for everyone; the restore is itself saved as a new change, so history
  is never lost.

## Exploring the brain

These gestures work while presenting and in input mode, on phones, tablets and computers.

| Action                 | Touchscreen                    | Trackpad or mouse                                              |
| ---------------------- | ------------------------------ | -------------------------------------------------------------- |
| Take hold of the brain | Double-tap it                  | Double-click it                                                |
| Turn it                | Drag with one finger           | Two-finger scroll, mouse wheel (`Shift` for sideways), or drag |
| Pull the parts apart   | Pinch out (pinch in to rejoin) | Pinch on a trackpad, or `Ctrl` + scroll                        |
| Let go                 | Double-tap anywhere            | Double-click anywhere                                          |

Letting go, or moving to another slide, returns the brain to what the slide shows. Exploring only changes the
local screen; other viewers keep seeing the slide as presented.
