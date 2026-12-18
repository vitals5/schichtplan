"""Config flow and options flow for the SchichtPlan integration."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import (
    CONF_CALENDARS,
    CONF_CREATE_CALENDARS,
    CONF_FORECAST_HORIZON_HOURS,
    CONF_MIN_SETBACK_MIN,
    CONF_PERSONS,
    CONF_PREHEAT_LEAD_MIN,
    CONF_SHOW_SIDEBAR,
    CONF_SIDEBAR_TITLE,
    CONF_VACATION_HOURS,
    DEFAULT_FORECAST_HORIZON_HOURS,
    DEFAULT_MIN_SETBACK_MIN,
    DEFAULT_PREHEAT_LEAD_MIN,
    DEFAULT_SHOW_SIDEBAR,
    DEFAULT_SIDEBAR_TITLE,
    DEFAULT_VACATION_HOURS,
    DOMAIN,
)
from .storage import SchichtPlanStore, _normalize_entity_list


def _build_schema(defaults: dict[str, Any]) -> vol.Schema:
    return vol.Schema(
        {
            vol.Optional(
                CONF_CALENDARS,
                default=defaults.get(CONF_CALENDARS, []),
            ): selector.EntitySelector(
                selector.EntitySelectorConfig(domain="calendar", multiple=True)
            ),
            vol.Optional(
                CONF_CREATE_CALENDARS,
                default=defaults.get(CONF_CREATE_CALENDARS, ""),
            ): selector.TextSelector(),
            vol.Optional(
                CONF_PERSONS,
                default=defaults.get(CONF_PERSONS, []),
            ): selector.EntitySelector(
                selector.EntitySelectorConfig(domain="person", multiple=True)
            ),
            vol.Optional(
                CONF_MIN_SETBACK_MIN,
                default=defaults.get(CONF_MIN_SETBACK_MIN, DEFAULT_MIN_SETBACK_MIN),
            ): selector.NumberSelector(
                selector.NumberSelectorConfig(
                    min=15,
                    max=480,
                    step=5,
                    mode=selector.NumberSelectorMode.BOX,
                    unit_of_measurement="min",
                )
            ),
            vol.Optional(
                CONF_PREHEAT_LEAD_MIN,
                default=defaults.get(CONF_PREHEAT_LEAD_MIN, DEFAULT_PREHEAT_LEAD_MIN),
            ): selector.NumberSelector(
                selector.NumberSelectorConfig(
                    min=0,
                    max=240,
                    step=5,
                    mode=selector.NumberSelectorMode.BOX,
                    unit_of_measurement="min",
                )
            ),
            vol.Optional(
                CONF_VACATION_HOURS,
                default=defaults.get(CONF_VACATION_HOURS, DEFAULT_VACATION_HOURS),
            ): selector.NumberSelector(
                selector.NumberSelectorConfig(
                    min=4,
                    max=168,
                    step=1,
                    mode=selector.NumberSelectorMode.BOX,
                    unit_of_measurement="h",
                )
            ),
            vol.Optional(
                CONF_FORECAST_HORIZON_HOURS,
                default=defaults.get(
                    CONF_FORECAST_HORIZON_HOURS, DEFAULT_FORECAST_HORIZON_HOURS
                ),
            ): selector.NumberSelector(
                selector.NumberSelectorConfig(
                    min=12,
                    max=168,
                    step=12,
                    mode=selector.NumberSelectorMode.BOX,
                    unit_of_measurement="h",
                )
            ),
            vol.Optional(
                CONF_SHOW_SIDEBAR,
                default=defaults.get(CONF_SHOW_SIDEBAR, DEFAULT_SHOW_SIDEBAR),
            ): selector.BooleanSelector(),
            vol.Optional(
                CONF_SIDEBAR_TITLE,
                default=defaults.get(CONF_SIDEBAR_TITLE, DEFAULT_SIDEBAR_TITLE),
            ): selector.TextSelector(),
        }
    )


def _normalize_input(user_input: dict[str, Any]) -> dict[str, Any]:
    title = str(user_input.get(CONF_SIDEBAR_TITLE) or DEFAULT_SIDEBAR_TITLE).strip()
    return {
        CONF_CALENDARS: _normalize_entity_list(user_input.get(CONF_CALENDARS, []), "calendar."),
        CONF_CREATE_CALENDARS: str(user_input.get(CONF_CREATE_CALENDARS) or "").strip(),
        CONF_PERSONS: _normalize_entity_list(user_input.get(CONF_PERSONS, []), "person."),
        CONF_MIN_SETBACK_MIN: int(user_input.get(CONF_MIN_SETBACK_MIN, DEFAULT_MIN_SETBACK_MIN)),
        CONF_PREHEAT_LEAD_MIN: int(user_input.get(CONF_PREHEAT_LEAD_MIN, DEFAULT_PREHEAT_LEAD_MIN)),
        CONF_VACATION_HOURS: int(user_input.get(CONF_VACATION_HOURS, DEFAULT_VACATION_HOURS)),
        CONF_FORECAST_HORIZON_HOURS: int(
            user_input.get(CONF_FORECAST_HORIZON_HOURS, DEFAULT_FORECAST_HORIZON_HOURS)
        ),
        CONF_SHOW_SIDEBAR: bool(user_input.get(CONF_SHOW_SIDEBAR, DEFAULT_SHOW_SIDEBAR)),
        CONF_SIDEBAR_TITLE: title or DEFAULT_SIDEBAR_TITLE,
    }


class SchichtPlanConfigFlow(ConfigFlow, domain=DOMAIN):
    """Handle a UI config flow for SchichtPlan."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()

        if user_input is not None:
            cleaned = _normalize_input(user_input)
            return self.async_create_entry(title="SchichtPlan", data=cleaned)

        return self.async_show_form(step_id="user", data_schema=_build_schema({}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return SchichtPlanOptionsFlow()


class SchichtPlanOptionsFlow(OptionsFlow):
    """Handle options changes for SchichtPlan."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            cleaned = _normalize_input(user_input)
            runtime_data = getattr(self.config_entry, "runtime_data", None)
            if runtime_data is not None and getattr(runtime_data, "store", None) is not None:
                store = runtime_data.store
            else:
                store = SchichtPlanStore(self.hass)
                await store.async_load(self.config_entry)
            await store.async_apply_options(self.config_entry, cleaned)
            return self.async_create_entry(title="", data=cleaned)

        merged: dict[str, Any] = {
            **self.config_entry.data,
            **self.config_entry.options,
            CONF_CREATE_CALENDARS: "",
        }
        runtime_data = getattr(self.config_entry, "runtime_data", None)
        if runtime_data is not None and getattr(runtime_data, "store", None) is not None:
            store = runtime_data.store
            settings = store.get_heating_settings(self.config_entry)
            merged[CONF_CALENDARS] = store.get_tracked_calendar_ids(self.config_entry)
            merged[CONF_PERSONS] = store.get_tracked_person_ids(self.config_entry)
            merged[CONF_MIN_SETBACK_MIN] = settings.min_setback_duration_min
            merged[CONF_PREHEAT_LEAD_MIN] = settings.preheat_lead_min
            merged[CONF_VACATION_HOURS] = settings.vacation_threshold_hours
            merged[CONF_FORECAST_HORIZON_HOURS] = settings.forecast_horizon_hours

        return self.async_show_form(
            step_id="init",
            data_schema=_build_schema(merged),
        )
