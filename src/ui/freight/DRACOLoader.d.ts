// Types for the trimmed loader beside this file (#339): the same class as three's, which only lacks the decoder-path
// setters. A type-only re-export, so the bundler never reaches three's own file and the decoder files it names.
export { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
