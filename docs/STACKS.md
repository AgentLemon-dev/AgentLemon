# Stacks

A stack groups skills, agents and councils by what you use them for, such as Finance classes or Job search. A council is still a team that does one job in order. An AI mark on a card says which AI runs the item.

## Organize your items

- Constellation, Map and Board on `/stacks` show the same stacks. The Board has one column per stack and a final No stack column. Use Move or drag a card to another stack.
- The item pop-up has a stack picker and a checkbox for each AI. Changing one setting leaves the other setting in place.
- The AI filter stays selected when you switch views. It dims other cards and reports how many items match. Your AIs leads to AI settings, routing rules, and the council split editor.
- Create, rename and delete stacks on the Board. Deleting a stack sends its cards to No stack. Existing categories and their assignments are used directly. `?layout=ais` opens the Board.
- A new account can pick its AIs and name a stack or use a suggested name. Connected AI saves still route to the AI that made them according to the account's routing rules.

## Hide items from Stacks

Use **Hide from Stacks** in an item's pop-up or its Board **Move** menu. The No stack column also has **Hide all** and checkboxes for hiding selected cards. The confirmation counts the items it will hide. Items saved later still appear in No stack.

Hidden items stay in your library and your AIs can still use them. Hiding leaves an item's stack and keeps its visibility and AI coverage. The confirmation names a shared stack before removing the item from its shared copy.

The filter counts visible items and reports the number hidden. **Hidden** opens the list. **Show again** and **Show all** return items to No stack. **Undo** restores the most recent hide to the original stacks. If an original stack has been deleted, use **Show again** to put its item in No stack. An item stays hidden if its web address changes.

## Share a stack

The Board switch shares a stack on your profile after its name passes the existing name check. The limit is 12 shared stacks with up to 100 items each. On a private account, approved followers see shared stacks, and Friends items remain available to friends only. Company sharing restrictions still apply.

If an item needs publishing, the confirmation lists every item that needs a review, including private members of a council. Each item gets its own web address and the same privacy and safety check as individual publishing. If you stop during the checks, nothing is submitted. Once all checks pass, skills and agents are submitted before councils. A failed submission lists what was already submitted and leaves the stack private. Retry reviews the items that still need it.

A newly submitted item appears as Pending verification while its first review is underway. Its contents are available to visitors only through the normal public review process. When the owner opens Stacks, the page checks the visibility of the items in shared stacks and switches a share off if a card was rejected, removed or made private. Moving a private item into a shared stack asks before publishing. Old AI shares are switched off when the owner opens Stacks, with a notice. To share again, switch on a stack from the Board.

On `/me`, Shared stacks uses the visitor's view. Visitors can make their own private copies of a public stack and its items, including council members. Those copies start with No AI yet. The stack keeps the original name when available.

## Storage and compatibility

- `users/{uid}/private/work_categories` stores stack names, IDs and one optional stack per item. Hidden choices travel with that private document. The 32 ordinary stack slots stay available, and placements and hidden choices share the existing 600-entry limit. New stack names reserve **Hidden** and existing stacks with that name keep it.
- Hidden markers use keys that older readers accept as assignments but cannot match to real item addresses. Each points to an existing category, with a reserved entry only when there are no ordinary stacks. Older tabs can still read the document and may show hidden items in No stack. The new views use the markers to leave them out.
- `users/{uid}/private/stacks` continues to store the AI settings, rules, placements and council splits. `stack_activity` keeps its existing role. Bookmarks saved before the Liked list stay stored in `stack_pins`, but Stacks no longer shows or counts them. Connected apps still receive them through `get_my_stack`. The routing and split helpers in `src/lib/stacks.ts` retain the connector contract.
- `profile_stacks/{uid}` holds share snapshots. IDs starting with `work:` identify category shares. Snapshots retain the `app` and `color` fields for older readers. The optional `pending` list holds only the keys of first submissions already sent to public review.
- The connector and `get_my_stack` keep their existing response, including the brief, item lists and council parts for the calling AI. Its tool name and response still use the word stack for compatibility. The private activity log tracks which items each AI loads and can be cleared in Settings.
