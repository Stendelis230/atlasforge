import { workerData, parentPort } from 'worker_threads';
import { runPipeline, PipelineOptions } from './pipeline';

const { resourcesPath, ...options } = workerData as PipelineOptions & { resourcesPath: string };
process.env['ATLASFORGE_RESOURCES'] = resourcesPath;

runPipeline(options as PipelineOptions)
  .then(result => parentPort!.postMessage({ ok: true, result }))
  .catch(err   => parentPort!.postMessage({ ok: false, error: (err as Error).message }));
