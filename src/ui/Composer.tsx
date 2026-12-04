import { useId, type FormEvent, type KeyboardEvent } from 'react'
import type { Generation } from './useFoundry'

import { MAX_PROMPT_LEN, MIN_PROMPT_LEN, type GenerationBlock } from '../contract'
import { quotaMessage } from './format'

export const COMPOSER_INPUT_ID = 'composer-input'

interface ComposerProps {
  value: string
  onChange(value: string): void
  onCreate(): void
  onRevise(): void
  onSample?(): void
  sampleTitle?: string
  canRevise: boolean
  busy: boolean
  generation: Generation
  healthChecked: boolean
  newRunBlocked: GenerationBlock | null
  activeTitle: string | null
}

export function Composer({
  value,
  onChange,
  onCreate,
  onRevise,
  onSample,
  sampleTitle,
  canRevise,
  busy,
  generation,
  healthChecked,
  newRunBlocked,
  activeTitle,
}: ComposerProps) {
  const hintId = useId()
  const trimmed = value.trim()
  const disabledByService = generation === false || newRunBlocked !== null
  const canSubmit = trimmed.length >= MIN_PROMPT_LEN && !busy && !disabledByService

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canSubmit) onCreate()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      if (canSubmit) onCreate()
    }
  }

  let hint = 'Ctrl / ⌘ + Enter 生成新作品。生成后自动检验，未通过检验的版本不会上展。'
  if (newRunBlocked) hint = quotaMessage(newRunBlocked.message, newRunBlocked.resetAt)
  else if (disabledByService) hint = '实时生成暂时不可用，可以保存并试玩馆藏示例。'
  else if (trimmed.length > 0 && trimmed.length < MIN_PROMPT_LEN) hint = `请至少输入 ${MIN_PROMPT_LEN} 个字符。`
  else if (healthChecked && generation === null) hint = '暂时无法确认生成服务状态，仍可尝试提交；失败时会显示原因。'

  return (
    <form className="composer" onSubmit={submit} aria-busy={busy} aria-labelledby="composer-title">
      <label id="composer-title" className="composer__label" htmlFor={COMPOSER_INPUT_ID}>
        描述一个可交互的微型世界
      </label>
      <div className="composer__field">
        <textarea
          id={COMPOSER_INPUT_ID}
          className="composer__input"
          value={value}
          maxLength={MAX_PROMPT_LEN}
          rows={3}
          placeholder="例如：雨夜的屋顶温室，拧动水阀让雨滴依次唤醒三株夜光植物。"
          aria-describedby={hintId}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <span className="composer__count" aria-hidden="true">
          {value.length}/{MAX_PROMPT_LEN}
        </span>
      </div>
      <p id={hintId} className={disabledByService ? 'composer__hint is-warning' : 'composer__hint'}>
        {hint}
      </p>
      <div className="composer__actions">
        {!disabledByService ? (
          <>
            <button type="submit" className="btn btn--primary" disabled={!canSubmit}>
              {busy ? '处理中…' : '生成新作品'}
            </button>
            <button
              type="button"
              className="btn btn--outline"
              disabled={!canSubmit || !canRevise}
              onClick={onRevise}
              aria-describedby={canRevise && activeTitle ? 'composer-base' : undefined}
            >
              修改当前作品
            </button>
          </>
        ) : null}
        {onSample && sampleTitle ? (
          <button
            type="button"
            className={`composer__sample btn ${disabledByService ? 'btn--primary' : 'btn--quiet'}`}
            onClick={onSample}
            disabled={busy}
          >
            保存并试玩《{sampleTitle}》
          </button>
        ) : null}
      </div>
      {canRevise && activeTitle ? (
        <p id="composer-base" className="composer__base">
          修改对象：<strong>{activeTitle}</strong>
        </p>
      ) : null}
    </form>
  )
}
