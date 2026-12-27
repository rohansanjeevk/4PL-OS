// TEST ONLY: the practice year screen by itself on the stand-in, served by tests/browser/practiceyear.spec.ts. It is in no
// build of the app. ?case=win|lose|broken&ms=<how long one run takes>
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { PracticeYearView } from '../../src/ui/PracticeYear';
import { standInParts, type Case } from './standin';

const q = new URLSearchParams(location.search);
createRoot(document.getElementById('root')!).render(<PracticeYearView parts={standInParts((q.get('case') ?? 'win') as Case, Number(q.get('ms') ?? 0))} />);
