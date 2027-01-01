import { Suspense } from 'react';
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
            {/* The shell's own boundary: a screen waiting for the Evolution controller suspends
                here, never above EvolutionHost, which is what mounts the controller (#2123). */}
            <Suspense fallback={null}>
              <Shell />
            </Suspense>
            <EvolutionHost />
          </EvolutionLightProvider>
        </KernelProvider>
      )}
    </SignInGate>
  );
}
