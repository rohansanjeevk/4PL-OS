// The Academy's tracks for this team: the built-in ones and, once an admin publishes a playbook as a lesson, "From
// your team" (#543), built from the log. A shipper team does not get lessons on the screens it does not have (#494).
import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { TRACKS } from '@/kernel/lessons';
import { withTeamTrack } from '@/kernel/lessons/fromteam';
import { tracksFor } from '@/kernel/teamkind';

export function useTracks() {
  const k = useKernel();
  return useMemo(() => tracksFor(k.teamKind, withTeamTrack(TRACKS, k.events, k.nameOf)), [k.events, k.nameOf, k.teamKind]);
}
