import { localTraces } from "eve/instrumentation/otel";

// Account consent does not write conversation content to local trace files.
export default localTraces({
  exportPolicy: { span: () => ({ redact: true, inputs: true, outputs: true }) },
});
