@tool
extends MCPBaseCommand
class_name MCPSystemCommands


func get_commands() -> Dictionary:
	return {
		"mcp_handshake": mcp_handshake,
		"reload_modules": reload_modules,
		"reload_module": reload_module,
		"get_modules_status": get_modules_status,
	}


func mcp_handshake(params: Dictionary) -> Dictionary:
	var server_version: String = params.get("server_version", "unknown")

	return _success({
		"addon_version": _get_addon_version(),
		"godot_version": Engine.get_version_info()["string"],
		"project_path": ProjectSettings.globalize_path("res://"),
		"project_name": ProjectSettings.get_setting("application/config/name", ""),
		"server_version_received": server_version,
		"module_system_enabled": true
	})


func reload_modules(params: Dictionary) -> Dictionary:
	var module_manager = _get_module_manager()
	if not module_manager:
		return _error("MODULE_MANAGER_NOT_FOUND", "Module manager not available")
	
	var err: Error = module_manager.reload_all_modules()
	if err != OK:
		return _error("RELOAD_FAILED", "Failed to reload all modules (error code: %d)" % err)
	
	return _success({
		"message": "All modules reloaded",
		"modules": module_manager.get_all_modules_info()
	})


func reload_module(params: Dictionary) -> Dictionary:
	var module_name: String = params.get("module_name", "")
	if module_name.is_empty():
		return _error("MISSING_PARAMETER", "Parameter 'module_name' is required")
	
	var module_manager = _get_module_manager()
	if not module_manager:
		return _error("MODULE_MANAGER_NOT_FOUND", "Module manager not available")
	
	var err: Error = module_manager.reload_module(module_name)
	if err != OK:
		return _error("RELOAD_FAILED", "Failed to reload module '%s' (error code: %d)" % [module_name, err])
	
	return _success({
		"message": "Module '%s' reloaded successfully" % module_name,
		"module": module_manager.get_module_info(module_name)
	})


func get_modules_status(params: Dictionary) -> Dictionary:
	var module_manager = _get_module_manager()
	if not module_manager:
		return _error("MODULE_MANAGER_NOT_FOUND", "Module manager not available")
	
	return _success({
		"modules": module_manager.get_all_modules_info()
	})


func _get_module_manager():
	if _plugin.has_method("get_module_manager"):
		return _plugin.get_module_manager()
	return null


func _get_addon_version() -> String:
	var config := ConfigFile.new()
	var err := config.load("res://addons/godot_mcp/plugin.cfg")
	if err == OK:
		return config.get_value("plugin", "version", "unknown")
	return "unknown"
