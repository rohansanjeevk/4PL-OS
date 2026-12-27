## One graphics engine, starting with the process flows (#1415)

The moving dots on a process card now run on a shared graphics engine. It has four levels: WebGPU, WebGL, 2D and one still
picture. It measures how long frames take and moves down by itself when a machine cannot keep up, when a laptop's battery is
low, or when the graphics device keeps failing. The line under the picture says which level is on and why. Pictures stop when
the tab is hidden or they are out of view, and start again by themselves if the graphics device is lost. The counts beside
the picture and the table are the same at every level. The globe, maps and load views are not on the engine yet.
