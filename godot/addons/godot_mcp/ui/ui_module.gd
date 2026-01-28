@tool
class_name MCPUIModule
extends RefCounted

const StatusPanel := preload("res://addons/godot_mcp/ui/status_panel.tscn")

var _plugin: EditorPlugin
var _status_panel: Control


# Module interface methods
func module_init(plugin: EditorPlugin, config: Dictionary) -> Error:
	_plugin = plugin
	_status_panel = StatusPanel.instantiate()
	
	if not _status_panel:
		return ERR_CANT_CREATE
	
	MCPLog.info("UI module initialized")
	return OK


func module_cleanup() -> void:
	if _status_panel:
		if _status_panel.get_parent():
			_status_panel.get_parent().remove_child(_status_panel)
		_status_panel.queue_free()
		_status_panel = null
	MCPLog.info("UI module cleaned up")


func module_get_state() -> Dictionary:
	var state := {}
	if _status_panel and _status_panel.has_method("get_status"):
		state["last_status"] = _status_panel.get_status()
	return state


func module_restore_state(state: Dictionary) -> Error:
	if _status_panel and _status_panel.has_method("set_status"):
		var last_status = state.get("last_status", "")
		if not last_status.is_empty():
			_status_panel.set_status(last_status)
	MCPLog.info("UI module state restored")
	return OK


func module_health_check() -> bool:
	return _status_panel != null


# Forwarding methods
func set_status(status: String) -> void:
	if _status_panel and _status_panel.has_method("set_status"):
		_status_panel.set_status(status)


func set_config(bind_mode, custom_ip: String, port_override_enabled: bool, port_override: int) -> void:
	if _status_panel and _status_panel.has_method("set_config"):
		_status_panel.set_config(bind_mode, custom_ip, port_override_enabled, port_override)


func get_panel() -> Control:
	return _status_panel


# Signal forwarding
var config_applied:
	get:
		if _status_panel and _status_panel.has_signal("config_applied"):
			return _status_panel.config_applied
		return null
