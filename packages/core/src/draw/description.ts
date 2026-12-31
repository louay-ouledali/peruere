import type { DrawModel, Lora, StoreCard } from '@app/shared'
import type { PartDescription } from '../app/register.ts'

export function picturePart(model: DrawModel): PartDescription {
  const { needs } = model
  const fit = model.unavailable || (needs?.fits === 'yes' ? 'Fits' : needs?.fits === 'slow' ? 'Fits, slowly' :
    needs?.fits === 'no' ? 'Does not fit' : 'Fit needs checking')
  return {
    kind: 'pictures', id: model.id, name: model.name, here: model.state === 'here' && !model.unavailable,
    abilities: [...(model.good ?? []), model.about].filter(Boolean),
    fit, asks: model.asks, source: model.page ?? model.repo, bytes: model.bytes,
    ...(needs?.measured && needs.seconds !== null ? { measured: { seconds: needs.seconds } } : {}),
  }
}

export function loraPart(lora: Lora): PartDescription {
  return {
    kind: 'loras', id: lora.id, name: lora.name, here: !lora.unavailable, bytes: lora.bytes,
    abilities: [lora.about ?? '', ...lora.words].filter(Boolean),
    fit: lora.unavailable ?? lora.recipe ?? 'Compatibility unverified',
    source: lora.from?.url,
  }
}

export function pictureCard(model: DrawModel): StoreCard {
  const part = picturePart(model)
  return { what: 'pictures', id: part.id, name: part.name, bytes: model.bytes,
    about: part.abilities.join(', ') || 'Picture generation', fits: part.fit ?? 'Fit needs checking',
    ...(model.repo ? { repo: model.repo } : {}), ...(model.maker ? { maker: model.maker.logo ?? model.maker.name } : {}),
    ...(model.unavailable || model.needs?.fits === 'no' ? { locked: true } : {}) }
}
