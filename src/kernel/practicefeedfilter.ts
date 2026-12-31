// Filter on the existing source label only; it is not proof of every run's provenance.
// Feed health and the overall summary continue to use every source.
export function practiceFeedRows<T extends { source: { simulated?: boolean } }>(feeds: readonly T[], practiceOnly: boolean, canSimulate: boolean): readonly T[] {
  return practiceOnly && canSimulate ? feeds.filter((feed) => feed.source.simulated === true) : feeds;
}
