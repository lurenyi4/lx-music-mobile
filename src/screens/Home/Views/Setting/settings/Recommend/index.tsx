import { memo, useState } from 'react'
import { View } from 'react-native'
import Section from '../../components/Section'
import SubTitle from '../../components/SubTitle'
import CheckBoxItem from '../../components/CheckBoxItem'
import InputItem from '../../components/InputItem'
import Button from '../../components/Button'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { testLlmConnection } from '@/core/recommend/llmClient'
import { clearRecommendProfile, useRecommendProfile } from '@/core/recommend/profile'
import { createStyle, toast } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const ytmEnable = useSettingValue('recommend.ytm.enable')
  const wyEnable = useSettingValue('recommend.providers.wy')
  const txEnable = useSettingValue('recommend.providers.tx')
  const autoRefill = useSettingValue('recommend.autoRefill')
  const aiEnable = useSettingValue('ai.enable')
  const aiProvider = useSettingValue('ai.provider')
  const aiBaseUrl = useSettingValue('ai.baseUrl')
  const aiModel = useSettingValue('ai.model')
  const aiApiKey = useSettingValue('ai.apiKey')
  const profile = useRecommendProfile()
  const [testing, setTesting] = useState(false)

  const handleTestAi = () => {
    if (testing) return
    setTesting(true)
    void testLlmConnection().then(() => {
      toast(t('setting_recommend_ai_test_ok'))
    }).catch((err: unknown) => {
      toast(`${t('setting_recommend_ai_test_fail')}: ${err instanceof Error ? err.message : String(err)}`)
    }).finally(() => {
      setTesting(false)
    })
  }

  return (
    <Section title={t('setting_recommend')}>
      <CheckBoxItem
        check={ytmEnable}
        label={t('setting_recommend_ytm_enable')}
        onChange={val => { updateSetting({ 'recommend.ytm.enable': val }) }}
      />
      <CheckBoxItem
        check={wyEnable}
        label={t('setting_recommend_wy_enable')}
        onChange={val => { updateSetting({ 'recommend.providers.wy': val }) }}
      />
      <CheckBoxItem
        check={txEnable}
        label={t('setting_recommend_tx_enable')}
        onChange={val => { updateSetting({ 'recommend.providers.tx': val }) }}
      />
      <CheckBoxItem
        check={autoRefill}
        label={t('setting_recommend_auto_refill')}
        onChange={val => { updateSetting({ 'recommend.autoRefill': val }) }}
      />

      <SubTitle title={t('setting_recommend_ai_title')}>
        <CheckBoxItem
          check={aiEnable}
          label={t('setting_recommend_ai_enable')}
          onChange={val => { updateSetting({ 'ai.enable': val, 'recommend.engine': val ? 'ai' : 'platform' }) }}
        />
        <View style={styles.providerRow}>
          <CheckBox
            need
            check={aiProvider === 'openai-compatible'}
            label="OpenAI Compatible"
            onChange={() => { updateSetting({ 'ai.provider': 'openai-compatible' }) }}
          />
          <CheckBox
            need
            check={aiProvider === 'anthropic'}
            label="Anthropic"
            onChange={() => { updateSetting({ 'ai.provider': 'anthropic' }) }}
          />
        </View>
        <InputItem
          label={t('setting_recommend_ai_base_url')}
          value={aiBaseUrl}
          placeholder="https://api.openai.com/v1"
          onChanged={(val, cb) => {
            const next = val.trim()
            updateSetting({ 'ai.baseUrl': next })
            cb(next)
          }}
        />
        <InputItem
          label={t('setting_recommend_ai_model')}
          value={aiModel}
          placeholder="gpt-4o-mini"
          onChanged={(val, cb) => {
            const next = val.trim()
            updateSetting({ 'ai.model': next })
            cb(next)
          }}
        />
        <InputItem
          label={t('setting_recommend_ai_api_key')}
          value={aiApiKey}
          placeholder={t('setting_recommend_ai_api_key_placeholder')}
          secureTextEntry
          onChanged={(val, cb) => {
            const next = val.trim()
            updateSetting({ 'ai.apiKey': next })
            cb(next)
          }}
        />
        <Text size={11} color={theme['c-font-label']} style={styles.hint}>
          {t('setting_recommend_ai_key_tip')}
        </Text>
        <View style={styles.btnRow}>
          <Button onPress={handleTestAi}>
            {testing ? t('setting_recommend_ai_testing') : t('setting_recommend_ai_test_btn')}
          </Button>
        </View>
      </SubTitle>

      <SubTitle title={t('setting_recommend_profile_title')}>
        <Text size={12} color={theme['c-font-label']} style={styles.hint}>
          {t('explore__profile_stats', { loves: profile.loves, completes: profile.completes })}
        </Text>
        <View style={styles.btnRow}>
          <Button
            onPress={() => {
              void clearRecommendProfile().then(() => {
                toast(t('setting_recommend_profile_cleared'))
              })
            }}
          >
            {t('setting_recommend_profile_clear')}
          </Button>
        </View>
      </SubTitle>
    </Section>
  )
})

const styles = createStyle({
  providerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 8,
  },
  hint: {
    marginTop: 4,
    marginBottom: 8,
  },
  btnRow: {
    flexDirection: 'row',
    marginTop: 4,
  },
})
