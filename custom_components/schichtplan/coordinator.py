"""DataUpdateCoordinator for SchichtPlan presence & comfort evaluation."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
import logging
from typing import Any
from zoneinfo import ZoneInfo

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.event import (
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as dt_util

from .const import (
    CONF_REFRESH_INTERVAL_MIN,
    DEFAULT_REFRESH_INTERVAL_MIN,
    DOMAIN,
)
from .engine import Stage2Evaluation, evaluate_household_presence
from .rules import project_agenda
from .storage import SchichtPlanStore

_LOGGER = logging.getLogger(__name__)


class SchichtPlanCoordinator(DataUpdateCoordinator[Stage2Evaluation]):
    """Periodically fetches calendar.get_events and reacts immediately to person.* changes."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        store: SchichtPlanStore,
    ) -> None:
        self.entry = entry
        self.store = store
        self._cached_agenda: dict[str, list[dict[str, Any]]] = {}
        self._unsub_listeners: list[Callable[[], None]] = []

        refresh_min = int(
            store.config.get("heating", {}).get(
                "refreshIntervalMin",
                entry.options.get(
                    CONF_REFRESH_INTERVAL_MIN,
                    entry.data.get(CONF_REFRESH_INTERVAL_MIN, DEFAULT_REFRESH_INTERVAL_MIN),
                ),
            )
        )
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=timedelta(minutes=max(1, refresh_min)),
        )

    def _get_timezone(self) -> ZoneInfo:
        tz_name = str(
            self.store.config.get("timeZone")
            or self.hass.config.time_zone
            or "Europe/Berlin"
        )
        try:
            return ZoneInfo(tz_name)
        except Exception:
            return ZoneInfo("Europe/Berlin")

    def _collect_real_person_states(self) -> dict[str, str]:
        person_ids = self.store.get_tracked_person_ids(self.entry)
        states: dict[str, str] = {}
        for pid in person_ids:
            st = self.hass.states.get(pid)
            states[pid] = st.state if st is not None else "unknown"
        return states

    def _evaluate_from_cache(self) -> Stage2Evaluation:
        tz = self._get_timezone()
        now_dt = dt_util.now(tz)
        cal_ids = self.store.get_tracked_calendar_ids(self.entry)
        real_states = self._collect_real_person_states()
        settings = self.store.get_heating_settings(self.entry)
        return evaluate_household_presence(
            now=now_dt,
            calendar_ids=cal_ids,
            agenda=project_agenda(
                self.store.config, self._cached_agenda,
                (now_dt - timedelta(hours=max(24, settings.vacation_threshold_hours), days=1)).date(),
                (now_dt + timedelta(hours=settings.forecast_horizon_hours, days=1)).date(),
                tz,
            ),
            real_person_states=real_states,
            settings=settings,
            tz=tz,
        )

    async def _async_fetch_agenda(self, cal_ids: list[str]) -> dict[str, list[dict[str, Any]]]:
        if not cal_ids:
            return {}

        tz = self._get_timezone()
        now_dt = dt_util.now(tz)
        settings = self.store.get_heating_settings(self.entry)
        lookback_hours = max(24, settings.vacation_threshold_hours)
        start_dt = now_dt - timedelta(hours=lookback_hours)
        end_dt = now_dt + timedelta(hours=max(1, settings.forecast_horizon_hours))

        service_data = {
            "start_date_time": start_dt.isoformat(),
            "end_date_time": end_dt.isoformat(),
        }

        try:
            response = await self.hass.services.async_call(
                "calendar",
                "get_events",
                service_data,
                target={"entity_id": cal_ids},
                blocking=True,
                return_response=True,
            )
            if isinstance(response, dict):
                return {
                    cid: list((response.get(cid) or {}).get("events", []))
                    for cid in cal_ids
                }
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug(
                "Batch calendar.get_events failed, falling back per calendar: %s", err
            )

        agenda: dict[str, list[dict[str, Any]]] = {}
        for cid in cal_ids:
            try:
                single_resp = await self.hass.services.async_call(
                    "calendar",
                    "get_events",
                    service_data,
                    target={"entity_id": [cid]},
                    blocking=True,
                    return_response=True,
                )
                if isinstance(single_resp, dict):
                    agenda[cid] = list((single_resp.get(cid) or {}).get("events", []))
                else:
                    agenda[cid] = []
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Could not fetch events for %s: %s", cid, err)
                agenda[cid] = list(self._cached_agenda.get(cid, []))
        return agenda

    async def _async_update_data(self) -> Stage2Evaluation:
        cal_ids = self.store.get_tracked_calendar_ids(self.entry)
        self._cached_agenda = await self._async_fetch_agenda(cal_ids)
        return self._evaluate_from_cache()

    @callback
    def async_reevaluate_cached(self) -> None:
        """Re-run pure-Python presence evaluation without waiting for calendar polling."""
        evaluation = self._evaluate_from_cache()
        self.async_set_updated_data(evaluation)

    def async_start_listeners(self) -> None:
        """Subscribe to tracked person.*, calendar.* state changes and 1-minute ticks."""
        self.async_stop_listeners()

        person_ids = self.store.get_tracked_person_ids(self.entry)
        cal_ids = self.store.get_tracked_calendar_ids(self.entry)

        @callback
        def _on_person_state_change(_event: Event) -> None:
            self.async_reevaluate_cached()

        @callback
        def _on_calendar_state_change(_event: Event) -> None:
            self.hass.async_create_task(self.async_request_refresh())

        @callback
        def _on_minute_tick(_now: Any) -> None:
            self.async_reevaluate_cached()

        if person_ids:
            self._unsub_listeners.append(
                async_track_state_change_event(
                    self.hass, person_ids, _on_person_state_change
                )
            )
        if cal_ids:
            self._unsub_listeners.append(
                async_track_state_change_event(
                    self.hass, cal_ids, _on_calendar_state_change
                )
            )

        self._unsub_listeners.append(
            async_track_time_interval(
                self.hass, _on_minute_tick, timedelta(minutes=1)
            )
        )

    @callback
    def async_stop_listeners(self) -> None:
        """Remove all registered state and timer listeners."""
        while self._unsub_listeners:
            unsub = self._unsub_listeners.pop()
            unsub()

    async def async_refresh_listeners_and_data(self) -> None:
        """Update subscriptions after config changes and trigger an immediate refresh."""
        refresh_min = int(
            self.store.config.get("heating", {}).get(
                "refreshIntervalMin", DEFAULT_REFRESH_INTERVAL_MIN
            )
        )
        self.update_interval = timedelta(minutes=max(1, refresh_min))
        self.async_start_listeners()
        await self.async_request_refresh()
