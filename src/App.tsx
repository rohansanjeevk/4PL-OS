import { KernelProvider } from '@/kernel/kernel';
import { Shell } from '@/ui/Shell';
import { EvolutionProvider } from '@/kernel/evolution';
import { ConnectWait } from '@/ui/ConnectWait';
import { SignInGate } from '@/ui/SignInGate';

export default function App() {
  return (
    <SignInGate>
      {(backend) => (
        <KernelProvider backend={backend}>
          <EvolutionProvider>
            <ConnectWait />
            <Shell />
          </EvolutionProvider>
        </KernelProvider>
      )}
    </SignInGate>
  );
}
