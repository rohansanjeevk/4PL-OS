import { KernelProvider } from '@/kernel/kernel';
import { Shell } from '@/ui/Shell';
import { EvolutionProvider } from '@/kernel/evolution';
import { SignInGate } from '@/ui/SignInGate';

export default function App() {
  return (
    <SignInGate>
      {(backend) => (
        <KernelProvider backend={backend}>
          <EvolutionProvider>
            <Shell />
          </EvolutionProvider>
        </KernelProvider>
      )}
    </SignInGate>
  );
}
