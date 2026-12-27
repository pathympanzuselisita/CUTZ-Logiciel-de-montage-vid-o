/** sharp / onnxruntime-web are optional in Transformers.js; Cutz reads images through FFmpeg and runs onnxruntime-node. */
const unavailable = () => { throw new Error('sharp is not bundled'); };
export default unavailable; export const InferenceSession = null; export const Tensor = null; export const env = {};
