## Tour steps point at what they describe again (#879)

Eleven steps in the guided tours pointed at nothing: some parts had been renamed, some appear only once there is data,
and feed keys exist only for a signed-in team's admin. The first are aimed correctly, the second point at the note
the screen shows until there is data, and the feed keys step is offered only to people who have them. The two tour
tests could not catch this, because they checked before the guide had finished looking. They now wait for its answer,
which is also quicker than the fixed pause.
