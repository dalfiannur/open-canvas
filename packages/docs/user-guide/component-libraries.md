---
pageClass: guide
title: Component Libraries
description: Publish components, styles, and variables from one file, use them in others, and take their updates.
---

# Component Libraries

A library shares a file's components, styles, and variables with your other files. The library is the file itself: each time you publish, the file keeps the new version and is saved. Files that use the library choose when to take it.

## Publish a Library

1. Open the file with the components you want to share.
2. Open **Assets**, then click **Manage libraries** beside the search field.
3. Click **Publish library**.
4. The first time, give the library an ID and a name. The ID can't change later.
5. Tick the changes to publish, and add a description if you like.
6. Click **Publish library**.

<GuideImage name="component-libraries/publish" alt="Publish library with the ID acme-ui, the name Acme UI, and the Button component ticked" />

A library always carries every style and variable collection in the file. Changes you leave unticked wait for the next time.

Publish from a saved file: a file on your computer, or a document in your [bucket](./cloud-storage). A file not saved yet keeps the version and saves it the next time you save. In a bucket, other documents see the new version once the document has finished uploading.

## Use a Library

1. Open **Assets → Manage libraries** in the file that needs it.
2. Turn the library on in **Browse libraries**, or, for a library file on your computer, click **Add library file…** and pick it.
3. Place its components from **Assets** as you place your own.

**Browse libraries** lists the libraries kept the way the file is: the library files this computer has opened or published, for a file on your computer, and the libraries of its bucket, for a document in a bucket. Under each library it says where it is.

A library's styles and variables can also be used on their own. The style pickers for fills, strokes, effects, text, and layout grids list them under the library's name, after the file's own, and the variable pickers list its variables under the library and collection. Choosing one brings it into the file.

A component brings the styles and variables it uses. A library's styles and variables can't be edited in a file that uses them: change them in the library's file and publish again. Instances stay editable like any other.

## Try Components Before Placing Them

**View → Components…** opens the component browser on this file's components; the libraries the file uses are listed under it. It also opens from the **Components** section of the page's properties when nothing is selected, from **Assets** (the browse button, a click on a component, or **View details**), from **Browse library** in **Manage libraries**, and from **Explore component** on a selected instance, which starts with that instance's property values. Its slots come along with the instances in them; other layers in a slot stay behind.

Pick a component to see it in the **Playground**, with its description, documentation links, and property controls, slots included. Changing a property changes only the preview, never the file. A component set also has a **Variants** view that lays every variant out by its properties; click one to try it in the playground. **Insert instance** places the component as you set it up in the middle of the view, and **Go to main component** shows this file's own component on its page.

**Go to main component** on an instance of a library's component opens the library's own file at that component, where you change it and publish again.

## Update to a New Version

When you open a file whose libraries published something newer, a notice says so; **Review** opens **Manage libraries → Updates** to see what changed. Nothing changes in your file until you choose.

1. Compare an instance before and after the update.
2. Update the selected instance, every instance of that component, the instances on this page, or all of them.

A library whose new version changes none of your instances, such as one changing only styles or variables you use, gets a row of its own; **Update** brings its styles and variables up to date.

Instances keep the changes you made to them, also on layers the library renamed. They lose only changes on layers the library removed. When an instance's variant is gone from the new version, the review says which variant it falls back to. **Undo** takes an update back.

## Where Libraries Live

A file that uses a library saves where the library is, so it finds it again on any computer:

- **A library file** on your computer is found by its path from the folder of the file that uses it, so the two can move together, or to another computer, as long as they stay side by side. Saving the file somewhere else keeps pointing at the same library file. In a browser, which knows no paths, Chromium-based browsers remember the library file you picked; other browsers ask for it each session.
- **A document in a bucket** uses the libraries of its own bucket. Another computer finds them once it connects to the same bucket.

A file uses only libraries kept the way it is kept, so everyone who opens it can reach them.

### When a Library Can't Be Read

A file keeps a copy of every component it uses from a library, and the versions it took, so it always opens and draws as you left it, even when the library can't be reached. A line under the tabs then says which library it is and why:

- **Allow access** gives the app the library file it may not read yet. On the desktop the Open dialog starts at the file, so one click gives it; in a browser it asks to read the file again.
- **Locate…** finds a library file that moved, for a file on your computer: pick it, and the file remembers where it is now, a change it saves like any other. A file that publishes another library is refused.
- **Retry** reads a library that couldn't be reached, such as one in a bucket while you were offline.

Versions you've used are kept on your computer, so their components still show and can be placed while you're offline. A file keeps the library versions it uses when you save it, and opens the same way even when the library can't be reached.

## From the Command Line

The CLI publishes a `.fig` file as a library the way the app does, keeping the version in the file:

```sh
open-pencil libraries publish design-system.fig --id design-system --name "Design System"
```

`open-pencil libraries list` shows the library a file publishes and the libraries it uses, with where it finds each:

```sh
open-pencil libraries list screens.fig
```
