## Street tiles follow dark mode (#1060)

Where `MAP_TILES_URL` is set, the street tiles on every flat map now use the dark style and dark icons when the screen is
dark; they always drew light before. Without tiles nothing changes. Tests: `maptilestest`.
