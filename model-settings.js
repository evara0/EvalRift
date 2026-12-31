'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const agent = require('./retrieval/mapping-agent')

function baseUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1024) throw Error('请填写 API 根地址')
  let url
  try {
    url = new URL(value.trim())
  } catch {
    throw Error('请填写包含协议的完整地址')
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw Error('远端服务请使用 HTTPS，HTTP 仅支持本机回环地址')
  if (url.username || url.password || /[?#]/.test(url.href)) throw Error('地址不能包含凭据、查询参数或片段')
  return url.href.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')
}

function validate(input) {
  const { base, name, key } = input
  if (typeof name !== 'string' || !name.trim() || name.length > 256 || /[\r\n]/.test(name))
    throw Error('请填写有效的模型名称')
  if (typeof key !== 'string' || key.length > 4096 || /[^\x21-\x7e]/.test(key.trim()))
    throw Error('请检查 API 密钥，不能包含空格或换行')
  return { base: baseUrl(base), name: name.trim(), key: key.trim() }
}

// Validation uses the same tool and request path as a real mapping, with no uploaded data.
const probe = agent.payload(
  agent.profile([{ query_id: 'sample', retrieved_doc_ids: ['doc'], relevant_doc_ids: ['doc'] }]),
)

function settings(env, file) {
  const defaults = {
    base: env.EVALRIFT_BASE_URL || '',
    name: env.EVALRIFT_MODEL || '',
    key: env.EVALRIFT_API_KEY || '',
  }
  let active = defaults
  let saved = false
  let version = randomUUID()
  if (file && fs.existsSync(file)) {
    try {
      active = validate(JSON.parse(fs.readFileSync(file, 'utf8')))
      saved = true
    } catch {
      console.warn('无法读取本机模型设置，已回退到启动配置。')
    }
  }

  function status() {
    let base = ''
    try {
      base = baseUrl(active.base)
    } catch {
      /* Do not expose malformed URLs or embedded credentials. */
    }
    return {
      model: Boolean(base && active.name),
      base,
      name: active.name,
      hasKey: Boolean(active.key),
      saved,
      override: active !== defaults,
      version,
    }
  }
  function modelEnv(config = active) {
    return {
      EVALRIFT_BASE_URL: baseUrl(config.base),
      EVALRIFT_MODEL: config.name,
      EVALRIFT_API_KEY: config.key,
    }
  }
  function replace(config, persist) {
    if (persist && !file) throw Error('当前服务未启用文件保存')
    try {
      if (persist) {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
        const temp = file + '.' + randomUUID()
        try {
          fs.writeFileSync(temp, JSON.stringify(config), { flag: 'wx', mode: 0o600 })
          fs.renameSync(temp, file)
        } finally {
          fs.rmSync(temp, { force: true })
        }
      } else if (file && saved) fs.rmSync(file, { force: true })
    } catch {
      throw Error('无法更新本机配置文件，请检查目录权限')
    }
    active = config
    saved = persist
    version = randomUUID()
    return status()
  }
  async function change(input, plan) {
    if (!input || input.version !== version) throw Error('设置已更改，请重新打开模型设置')
    if (input.action === 'reset') return replace(defaults, false)
    if (!['test', 'save'].includes(input.action) || typeof input.persist !== 'boolean')
      throw Error('无效的设置操作')
    const config = validate(input)
    if (!config.key && input.keepKey === true && config.base === status().base) config.key = active.key
    if (input.action === 'save') return replace(config, input.persist)
    try {
      const response = await plan(probe, modelEnv(config))
      if (
        !response.suggestions.some(
          (s) => s.key === 'query' && s.field === probe.rules.find((r) => r.key === 'query').field,
        )
      )
        throw Error()
      return { ok: true }
    } catch (error) {
      if (error.name === 'TimeoutError') throw Error('连接超时，请检查地址与模型服务')
      if (error.status === 401 || error.status === 403) throw Error('鉴权失败，请检查 API 密钥和模型访问权限')
      if (error.status === 404) throw Error('接口或模型不存在，请检查 API 根地址和模型名')
      if (error.status === 429) throw Error('服务限流或额度不足，请稍后重试')
      if (error.status) throw Error('服务返回 HTTP ' + error.status + '，请检查模型及工具调用支持')
      if (error.cause) throw Error('无法连接模型服务，请检查网络与地址')
      throw Error('未获得有效的字段映射，请确认模型支持 Chat Completions 工具调用')
    }
  }
  return { status, modelEnv, change }
}
module.exports = { settings }
