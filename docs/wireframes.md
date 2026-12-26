# Connected wireframes

Open a service Space and choose **Wireframes → New wireframe**. The first screen is mobile sized. Add other sizes from **+ Frame**. Choose **Fit** to see all screens, or double-click a control to focus its screen.

## Pages and folders

Expand a document under **Wireframes** in the main sidebar to browse folders and open a specific page. In Edit mode, the sidebar and the Pages panel both show the current draft. Switching pages in the same document keeps unsaved changes. Save before switching documents.

Each frame is a page in the Pages tree. Select the Pages heading for the root or select a folder, then choose Folder to create a subfolder or Page to add a mobile, tablet or desktop frame. Selecting a page focuses it on the canvas and shows its controls in Layers.

Drag a page or folder onto a folder or the Pages heading, or choose Move. Removing a folder promotes its contents one level. The canvas coordinates and interaction destinations stay intact. The tree supports 16 folder levels. Save the wireframe to keep the tree in its version history.

## Drawing

- Click a library item to insert it in the selected container, or drag it to the desired position. Move layers directly. Drag the square handle to resize. In a row, column or grid, order layers with Earlier and Later.
- Set direction on any container. Use Fill available width with a column or grid for responsive forms. Free layouts keep fixed coordinates.
- Turn on Multi-select and click each layer, or tick the checkboxes in Layers. You can also drag a selection rectangle on blank frame space or use Shift, Command or Ctrl while clicking sibling layers. Drag the title to move the frame. In Free layout, use Group in the top toolbar or right-click the selection. Align edges or centers, or distribute three or more layers evenly.
- Drag any member to move the group. Double-click to enter a nested group one level at a time, or hold Alt or Option and click for direct selection. Escape steps out. Resize a group with its square handle. Use Ungroup to release its members at their current positions.
- Rename groups in Design. Collapse them in Layers, select obscured controls, or lock the selection with Command or Ctrl + Shift + L. A hidden layer can be shown by an interaction.
- Space-drag pans. Ctrl or Command with the wheel zooms. Ctrl or Command with C, V, D, G, Shift-G, Z and Shift-Z copies, pastes, duplicates, groups, ungroups, undoes and redoes. The clipboard belongs to the open document.
- Make reusable shares a control's label, content and validation with copies. Position, source bindings and interactions remain per instance. Detach to customize.

## Example payment

1. Create a machine with initial Registered, final Paid and a Pay transition guarded by `amount >= 100`. Define amount as a Number.
2. Create Checkout and Receipt frames. Add an Input with data key `amount`, type number and Required. Add a Pay button. In Flow choose the machine, then add a Submit interaction with action Transition and destination Pay.
3. On the same button add Success → Navigate → Receipt and Error → Toast with an explanatory message. Dragging the round arrow creates an unconditional Click navigation, so use Success for guarded routes.
4. Play from Checkout. Enter 50 and then 100. The simulator validates active fields, checks the guard, and moves to Receipt only after success. Use Reset to repeat. The state selector allows direct inspection of other states. Empty state-rule columns mean all states.
5. For a simulated service, attach a Mock API action with a JSON object. Its keys update local data. Toggle Simulate API error for the failure path. Interactions do not execute external requests. File inputs keep only the local filename.

## Traceability and teamwork

Use Links to browse accessible sources. Choose a table column, API field or event property after adding its source. Impact lists affected controls and flags missing fields and type changes. Reopen after source edits to reload the workspace catalog.

Save creates an immutable revision. History restores a revision into the draft. Save again to publish that restoration. History excludes revisions whose linked sources are no longer available to the viewer. While editing, the app checks for saved versions every 15 seconds and on focus. Merge independent layer edits, or save a separate copy for conflicting edits. Unsaved pointer movements and drafts are local.

The service applies migration 4 on upgrade. Documents are limited to 1 MB, 1,500 layers, 16 nesting levels and 150 distinct source links. Existing diagram documents keep their original format.
