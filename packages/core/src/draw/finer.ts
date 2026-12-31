import type { ChildProcess } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import type { DrawWish } from '@app/shared'
import { modelArgs, plainWords } from './args.ts'
import { finerSize, FINER_STRENGTH } from './needs.ts'
import { pictureServer } from './program.ts'
import { object, type Recipe } from './recipes.ts'

export async function renderFiner(o: {
  wish: DrawWish & { seed: number }; recipe: Recipe; parts: Record<string, string>; begin?: Buffer | undefined
  programDir: string; modelDir: string; loraDir: string; signal: AbortSignal
  onChild: (child: ChildProcess) => void; progress: (doing: string, step?: number, of?: number) => void
}): Promise<Buffer> {
  const { wish, recipe, signal } = o
  const engine = await pictureServer(o.programDir, o.modelDir, [...modelArgs(recipe, o.parts), '--lora-model-dir', o.loraDir], signal, o.onChild)
  const request = async (endpoint: string, body?: object): Promise<Record<string, unknown>> => {
    const response = await fetch(engine.url + endpoint, { signal, redirect: 'error',
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`The picture server returned HTTP ${response.status}.`)
    }
    return object(await response.json())
  }
  try {
    const capabilities = await request('/sdcpp/v1/capabilities')
    if (object(object(capabilities.features_by_mode).img_gen).hires !== true) throw new Error('This picture runtime does not support Finer with these weights.')
    const [target_width, target_height] = finerSize(wish.width, wish.height)
    const source = o.begin?.toString('base64')
    const created = await request('/sdcpp/v1/img_gen', {
      prompt: plainWords(wish.text), negative_prompt: plainWords(wish.not ?? ''),
      width: wish.width, height: wish.height, seed: wish.seed, batch_count: 1, output_format: 'png', embed_image_metadata: false,
      sample_params: { sample_method: recipe.sampler, scheduler: recipe.scheduler, flow_shift: recipe.flowShift, sample_steps: wish.steps, guidance: { txt_cfg: wish.guidance } },
      hires: { enabled: true, upscaler: 'Lanczos', target_width, target_height, steps: wish.steps, denoising_strength: FINER_STRENGTH },
      ...(wish.loras.length ? { lora: wish.loras.map(({ id, strength }) => ({ path: id, multiplier: strength })) } : {}),
      ...(source && wish.from ? recipe.input === 'reference' ? { ref_images: [source] } : { init_image: source, strength: wish.from.change } : {}),
    })
    if (typeof created.id !== 'string' || !/^job_[a-z0-9]+$/i.test(created.id)) throw new Error('The picture server did not return a job ID.')
    let refining = false
    for (;;) {
      await wait(400, undefined, { signal })
      const job = await request(`/sdcpp/v1/jobs/${created.id}`)
      if (job.status === 'completed') {
        const images = object(job.result).images, data = Array.isArray(images) ? object(images[0]).b64_json : null
        if (typeof data !== 'string' || !data) throw new Error('The picture server returned an empty result.')
        const png = Buffer.from(data, 'base64')
        if (png.length < 24 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw new Error('The picture server returned an invalid PNG.')
        return png
      }
      if (job.status === 'failed' || job.status === 'canceled' || job.status === 'cancelled') {
        const message = object(job.error).message
        throw new Error(typeof message === 'string' ? message : 'Finer stopped before the picture was ready.')
      }
      const progress = object(job.progress)
      refining ||= progress.stage === 'upscaling'
      o.progress(refining ? 'Refining details' : progress.stage === 'sampling' ? 'Drawing' : 'Getting ready',
        typeof progress.sampling_step === 'number' ? progress.sampling_step : undefined,
        typeof progress.sampling_steps === 'number' ? progress.sampling_steps : undefined)
    }
  } finally { await engine.close() }
}
