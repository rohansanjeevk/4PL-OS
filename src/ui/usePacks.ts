// The product master (#462) for the load planners: projected from this workspace's log, with the simulator's sample
// package sizes allowed only in the sandbox.
import { useKernel } from '@/kernel/kernel';
import { productMaster, type ProductMaster } from '@/kernel/product';

export function useProductMaster(): ProductMaster {
  const k = useKernel();
  return productMaster(k.events, k.canSimulate);
}
