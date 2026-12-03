import { useId, type FormEvent, type KeyboardEvent } from 'react'
import type { Generation } from './useFoundry'

import { MAX_PROMPT_LEN, MIN_PROMPT_LEN } from '../contract'

interface ComposerProps {
  value: string
  onChange(value: string): void
  onCreate(): void
  onRevise(): void
  canRevise: boolean
  busy: boolean
  generation: Generation
  healthChecked: boolean
  activeTitle: string | null
}

export function Composer({
  value,
  onChange,
  onCreate,
  onRevise,
  canRevise,
  busy,
  generation,
  healthChecked,
  activeTitle,
}: ComposerProps) {
  const fieldId = useId()
  const hintId = useId()
  const trimmed = value.trim()
  const disabledByService = generation === false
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

  let hint = 'Ctrl / ⌘ + Enter 铸造新世界。每件作品都会经过构思、铸造、检验，必要时修复后才入藏。'
  if (disabledByService) hint = '生成服务当前未开放。下方两件馆藏展品仍可完整游玩与检阅。'
  else if (trimmed.length > 0 && trimmed.length < MIN_PROMPT_LEN) hint = '请至少输入 4 个字符。'
  else if (healthChecked && generation === null) hint = '暂时无法确认生成服务状态，仍可尝试提交；失败时会给出原因。'

  return (
    <form className="composer" onSubmit={submit} aria-busy={busy}>
      <label className="composer__label" htmlFor={fieldId}>
        用一句话，写下你想要的微型世界
      </label>
      <div className="composer__field">
        <textarea
          id={fieldId}
          className="composer__input"
          value={value}
          maxLength={MAX_PROMPT_LEN}
          rows={2}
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
        <button type="submit" className="btn btn--primary" disabled={!canSubmit}>
          {busy ? '铸造台忙碌中…' : '铸造新世界'}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={!canSubmit || !canRevise}
          onClick={onRevise}
          title={canRevise && activeTitle ? `在「${activeTitle}」的基础上生成新版本` : undefined}
        >
          在此基础上修改
        </button>
        {canRevise && activeTitle ? (
          <span className="composer__base">
            修改对象：<strong>{activeTitle}</strong>
          </span>
        ) : null}
      </div>
    </form>
  )
}
