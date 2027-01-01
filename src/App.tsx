import { KernelProvider } from '@/kernel/kernel';
import { Shell } from '@/ui/Shell';
import { EvolutionHost, EvolutionLightProvider } from '@/kernel/evolutioncontext';
import { ConnectWait } from '@/ui/ConnectWait';
import { SignInGate } from '@/ui/SignInGate';

export default function App() {
  return (
    <SignInGate>
      {(backend) => (
        <KernelProvider backend={backend}>
          <EvolutionLightProvider>
            <ConnectWait />
            <Shell />
            <EvolutionHost />
          </EvolutionLightProvider>
        </KernelProvider>
      )}
    </SignInGate>
  );
}
