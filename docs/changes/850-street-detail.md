## Street detail on the live map (#850, part of #845)

Where the build carries `MAP_TILES_URL`, Network → Map zooms to street level, opens a picked site at its streets, and
says whether the streets are drawn, loading or could not be read. Without it nothing changes and no map service is
contacted. Test: `livemap.spec`.
