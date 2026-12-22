// Opens the control room (#835) from anywhere (the Tower, the Globe, the command palette) without each of them
// importing it: the Shell listens and loads the control room's file only when it is first asked for.
export const CONTROL_ROOM_EVENT = '4pl:control-room';
export const openControlRoom = () => window.dispatchEvent(new Event(CONTROL_ROOM_EVENT));
