# Before designing

Codex leads the conversation and writes the brief. The user can answer in ordinary language, share a reference, or delegate a choice. Scale the detail to the job. A crop needs less discussion than a new product.

## Start with what is known

Read the request, existing brief, source files, references and relevant revision notes. Inspect facts available from the files or apps. For a branch, compare the chosen source with the latest decisions. Summarize the intended outcome in one sentence. Flag conflicts such as an old material choice that a newer message supersedes.

## Ask in small rounds

Ask the two to four unanswered questions most likely to change the result. One precise question is enough for a small edit. Group related questions, give concrete choices where useful and let the user describe a different answer. Explain a consequence when a choice is hard to reverse. Avoid asking for information already supplied.

1. Who will use this, where, and what problem should it solve?
2. What must be present, protected or excluded? What would make the result unusable?
3. Which part of the reference matters most? What should be different?
4. When goals compete, what would the user give up first? Offer a concrete choice using time, cost, quality or complexity.
5. What needs to be delivered, where will it go, and how will the user judge success?

Use these as prompts. Select the relevant ones and adapt them to the work.

| Medium | Questions that can change the design | First useful check |
|---|---|---|
| Printed part or CAD | What does it mate with? Where can we measure clearance? What forces, heat, moisture and cleaning will it see? Which material and hardware are available? Is time a target or a hard limit? | Dimensioned section, fit coupon or slicer comparison |
| 3D render | Which views matter? What scale, finish, lighting and background should the object have? Does another app need an editable asset? | Low-resolution camera and material proof |
| Photo | Which subject, colors and details must stay intact? How much retouching is appropriate? Where will the crop appear? | Before and after at output size plus a detail crop |
| Video or animation | What should the viewer remember? What footage is essential? Which duration, pacing, platform, captions and audio are needed? | Storyboard or short rough cut |
| Graphics or layout | What should be read first? Which copy, logo and brand rules are fixed? What sizes, bleed, contrast or accessibility needs apply? | Layout at the smallest intended size |
| Audio | What should stand out? What room sound or character should remain? Where will it play and what delivery spec applies? | Short level-matched sample and playback check |

For mixed projects, identify dependencies. A product animation may need locked geometry before final lighting. Ask about the dependency first.

## Turn answers into a design

Write the project’s [brief](templates/brief.md) in the user's terms. Remove unused prompts. Make each essential requirement testable, including visual judgments through a specific comparison or review. Keep proposed solutions distinct from the user's needs. For example, “keep the wash mitt away from grit” is a goal. A 5.7 mm slot is one proposed way to achieve it. Check that the user wants sediment to pass through before optimizing the slot.

For 3D work, name the lead app (Blender only, Blender first or SolidCraft first) and why, using the table in [AGENTS.md](AGENTS.md#choose-the-lead-3d-app). Ask the user only if the answer changes what they get, such as whether they need to edit dimensions later.

Summarize the proposed approach, the most important tradeoff and unresolved decisions. Wait for answers before committing to work that depends on them. For missing optional details, record reasonable defaults. Never treat silence as approval.

## Use the brief throughout

Start with the cheapest check that could disprove a design assumption. Compare the first preview against the requirements. If feedback changes a target, update the brief and record the reason in the new revision. Keep prior revision evidence intact. At handoff link the brief, editable source, preview and outputs. State what passed, what failed, and what still requires testing or user judgment.
