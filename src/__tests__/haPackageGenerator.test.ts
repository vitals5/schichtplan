import { describe, expect, it } from 'vitest'
import checkedInYaml from '../../homeassistant/packages/schichtplan_presence.yaml?raw'
import { createDefaultAppConfig } from '../data/defaults'
import { generateHAPackageYaml } from '../utils/haPackageGenerator'

describe('haPackageGenerator YAML package generation', () => {
  it('generates valid Stage 2 YAML with all 6 default_entity_id entities and custom parameters', () => {
    const cfg = createDefaultAppConfig()
    cfg.heating = {
      ...cfg.heating!,
      minSetbackDurationMin: 120,
      preheatLeadMin: 45,
      vacationThresholdHours: 36,
      comfortTempC: 21.5,
      setbackTempC: 17.5,
      vacationTempC: 15,
      climateEntities: ['climate.wohnzimmer', 'climate.bad'],
    }

    const yaml = generateHAPackageYaml(cfg)

    expect(yaml).not.toContain('\t')
    expect(yaml).toContain('default_entity_id: binary_sensor.schichtplan_haus_geplant_leer')
    expect(yaml).toContain('default_entity_id: sensor.schichtplan_naechste_abfahrt')
    expect(yaml).toContain('default_entity_id: sensor.schichtplan_naechste_rueckkehr')
    expect(yaml).toContain('default_entity_id: sensor.schichtplan_leerphase_dauer')
    expect(yaml).toContain('default_entity_id: binary_sensor.schichtplan_jemand_real_zuhause')
    expect(yaml).toContain('default_entity_id: sensor.schichtplan_heizung_komfort_status')

    expect(yaml).toContain('initial: 120')
    expect(yaml).toContain('initial: 45')
    expect(yaml).toContain('initial: 36')
    expect(yaml).toContain('initial: false')

    expect(yaml).toContain('21.5')
    expect(yaml).toContain('17.5')
    expect(yaml).toContain('15')
    expect(yaml).toContain('- climate.wohnzimmer')
    expect(yaml).toContain('- climate.bad')
    expect(yaml).toContain("is_state('person.viktor', 'home') or is_state('person.anna', 'home')")
  })

  it('matches checked-in homeassistant/packages/schichtplan_presence.yaml verbatim for default config', () => {
    const expected = generateHAPackageYaml(createDefaultAppConfig())
    expect(checkedInYaml).toBe(expected)
  })
})
