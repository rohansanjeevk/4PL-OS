import { KernelProvider } from '@/kernel/kernel';
import { Shell } from '@/ui/Shell';
import { EvolutionProvider } from '@/kernel/evolution';

export default function App() {
  return (
    <KernelProvider>
      <EvolutionProvider>
        <Shell />
      </EvolutionProvider>
    </KernelProvider>
  );
}
