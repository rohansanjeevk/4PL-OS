// Starts Tesseract's own worker (worker.min.js, beside this file) with one change: the English model is published as
// eng.traineddata.gz.wasm, because the artifact service refuses .gz files (#326), so its request for
// eng.traineddata.gz is sent to that name. The bytes are the same gzipped model; Tesseract unpacks them itself.
const fetchAsIs = self.fetch.bind(self);
self.fetch = (url, init) => fetchAsIs(String(url).replace(/\.traineddata\.gz$/, '.traineddata.gz.wasm'), init);
importScripts('worker.min.js');
