@tool
class_name MCPModuleConfig
extends RefCounted

const SETTING_RETRY_COUNT := "godot_mcp/module_retry_count"
const SETTING_RETRY_BACKOFF_BASE := "godot_mcp/module_retry_backoff_base"
const SETTING_MAX_RETRY_TIME := "godot_mcp/module_max_retry_time"
const SETTING_AUTO_RELOAD := "godot_mcp/module_auto_reload"


static func ensure_settings() -> void:
	if not ProjectSettings.has_setting(SETTING_RETRY_COUNT):
		ProjectSettings.set_setting(SETTING_RETRY_COUNT, MCPConstants.DEFAULT_MODULE_RETRY_COUNT)
		ProjectSettings.set_initial_value(SETTING_RETRY_COUNT, MCPConstants.DEFAULT_MODULE_RETRY_COUNT)
		ProjectSettings.add_property_info({
			"name": SETTING_RETRY_COUNT,
			"type": TYPE_INT,
			"hint": PROPERTY_HINT_RANGE,
			"hint_string": "0,10,1"
		})
	
	if not ProjectSettings.has_setting(SETTING_RETRY_BACKOFF_BASE):
		ProjectSettings.set_setting(SETTING_RETRY_BACKOFF_BASE, MCPConstants.DEFAULT_MODULE_RETRY_BACKOFF_BASE)
		ProjectSettings.set_initial_value(SETTING_RETRY_BACKOFF_BASE, MCPConstants.DEFAULT_MODULE_RETRY_BACKOFF_BASE)
		ProjectSettings.add_property_info({
			"name": SETTING_RETRY_BACKOFF_BASE,
			"type": TYPE_FLOAT,
			"hint": PROPERTY_HINT_RANGE,
			"hint_string": "0.5,5.0,0.1"
		})
	
	if not ProjectSettings.has_setting(SETTING_MAX_RETRY_TIME):
		ProjectSettings.set_setting(SETTING_MAX_RETRY_TIME, MCPConstants.DEFAULT_MODULE_MAX_RETRY_TIME)
		ProjectSettings.set_initial_value(SETTING_MAX_RETRY_TIME, MCPConstants.DEFAULT_MODULE_MAX_RETRY_TIME)
		ProjectSettings.add_property_info({
			"name": SETTING_MAX_RETRY_TIME,
			"type": TYPE_FLOAT,
			"hint": PROPERTY_HINT_RANGE,
			"hint_string": "10.0,120.0,1.0"
		})
	
	if not ProjectSettings.has_setting(SETTING_AUTO_RELOAD):
		ProjectSettings.set_setting(SETTING_AUTO_RELOAD, MCPConstants.DEFAULT_MODULE_AUTO_RELOAD)
		ProjectSettings.set_initial_value(SETTING_AUTO_RELOAD, MCPConstants.DEFAULT_MODULE_AUTO_RELOAD)
		ProjectSettings.add_property_info({
			"name": SETTING_AUTO_RELOAD,
			"type": TYPE_BOOL
		})
	
	ProjectSettings.save()


static func get_retry_count() -> int:
	return ProjectSettings.get_setting(SETTING_RETRY_COUNT, MCPConstants.DEFAULT_MODULE_RETRY_COUNT)


static func get_retry_backoff_base() -> float:
	return ProjectSettings.get_setting(SETTING_RETRY_BACKOFF_BASE, MCPConstants.DEFAULT_MODULE_RETRY_BACKOFF_BASE)


static func get_max_retry_time() -> float:
	return ProjectSettings.get_setting(SETTING_MAX_RETRY_TIME, MCPConstants.DEFAULT_MODULE_MAX_RETRY_TIME)


static func get_auto_reload() -> bool:
	return ProjectSettings.get_setting(SETTING_AUTO_RELOAD, MCPConstants.DEFAULT_MODULE_AUTO_RELOAD)
