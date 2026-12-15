import { translate } from '@docusaurus/Translate';

const names: Record<string, string> = {
  total_tps_normalized_8gpu: translate({
    id: 'catalog.metric.total_tps_normalized_8gpu',
    message: '8 卡归一化总吞吐量',
  }),
  total_tps: translate({
    id: 'catalog.metric.total_tps',
    message: '总吞吐量（tok/s）',
  }),
  total_tpm: translate({
    id: 'catalog.metric.total_tpm',
    message: '总吞吐量（TPM）',
  }),
  input_tpm: translate({
    id: 'catalog.metric.input_tpm',
    message: '输入吞吐量',
  }),
  output_tpm: translate({
    id: 'catalog.metric.output_tpm',
    message: '输出吞吐量',
  }),
  cached_input_tpm: translate({
    id: 'catalog.metric.cached_input_tpm',
    message: '缓存命中输入吞吐量',
  }),
  uncached_input_tpm: translate({
    id: 'catalog.metric.uncached_input_tpm',
    message: '未缓存输入吞吐量',
  }),
  total_tpm_per_gpu: translate({
    id: 'catalog.metric.total_tpm_per_gpu',
    message: '单卡总吞吐量',
  }),
  input_tpm_per_gpu: translate({
    id: 'catalog.metric.input_tpm_per_gpu',
    message: '单卡输入吞吐量',
  }),
  output_tpm_per_gpu: translate({
    id: 'catalog.metric.output_tpm_per_gpu',
    message: '单卡输出吞吐量',
  }),
  cached_input_tpm_per_gpu: translate({
    id: 'catalog.metric.cached_input_tpm_per_gpu',
    message: '单卡缓存命中输入吞吐量',
  }),
  uncached_input_tpm_per_gpu: translate({
    id: 'catalog.metric.uncached_input_tpm_per_gpu',
    message: '单卡未缓存输入吞吐量',
  }),
  request_rate: translate({
    id: 'catalog.metric.request_rate',
    message: '请求吞吐量（RPS）',
  }),
  request_output_tps: translate({
    id: 'catalog.metric.request_output_tps',
    message: '单请求生成速度',
  }),
  request_prefill_tps: translate({
    id: 'catalog.metric.request_prefill_tps',
    message: '单请求预填充速度',
  }),
  ttft_ms: translate({
    id: 'catalog.metric.ttft_ms',
    message: '首 Token 延迟降幅',
  }),
  itl_ms: translate({
    id: 'catalog.metric.itl_ms',
    message: 'Token 间延迟降幅',
  }),
  tpot_ms: translate({
    id: 'catalog.metric.tpot_ms',
    message: '每个输出 Token 耗时降幅',
  }),
};

export function metricLabel(metric: string): string {
  const [name, statistic] = metric.split('@');
  if (!Object.hasOwn(names, name)) return metric;
  if (!statistic) return names[name];
  const suffix =
    statistic === 'mean'
      ? translate({ id: 'catalog.metric.mean', message: '均值' })
      : statistic.toUpperCase();
  return `${names[name]} · ${suffix}`;
}
