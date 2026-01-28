@tool
class_name MCPModuleLoader
extends RefCounted

enum ModuleState {
	UNLOADED,
	LOADING,
	LOADED,
	FAILED,
	RETRYING
}

class ModuleInstance:
	var name: String
	var script_path: String
	var instance: Object
	var state: ModuleState = ModuleState.UNLOADED
	var retry_count: int = 0
	var last_error: String = ""
	var load_time: float = 0.0
	var dependencies: Array[String] = []
	
	func _init(p_name: String, p_script_path: String, p_dependencies: Array[String] = []):
		name = p_name
		script_path = p_script_path
		dependencies = p_dependencies


func load_module(module: ModuleInstance, plugin: EditorPlugin, config: Dictionary) -> Error:
	if module.state == ModuleState.LOADED:
		MCPLog.warn("Module '%s' already loaded" % module.name)
		return OK
	
	module.state = ModuleState.LOADING
	module.last_error = ""
	var start_time := Time.get_ticks_msec()
	
	# Load the script
	if not FileAccess.file_exists(module.script_path):
		module.state = ModuleState.FAILED
		module.last_error = "Script file not found: %s" % module.script_path
		MCPLog.error("Failed to load module '%s': %s" % [module.name, module.last_error])
		return ERR_FILE_NOT_FOUND
	
	var script: Script = load(module.script_path)
	if not script:
		module.state = ModuleState.FAILED
		module.last_error = "Failed to load script: %s" % module.script_path
		MCPLog.error("Failed to load module '%s': %s" % [module.name, module.last_error])
		return ERR_FILE_CANT_OPEN
	
	# Instantiate
	var instance: Object = script.new()
	if not instance:
		module.state = ModuleState.FAILED
		module.last_error = "Failed to instantiate module"
		MCPLog.error("Failed to load module '%s': %s" % [module.name, module.last_error])
		return ERR_CANT_CREATE
	
	# Add to scene tree if it's a Node
	if instance is Node:
		plugin.add_child(instance)
	
	# Initialize module if it has the interface
	if instance.has_method("module_init"):
		var err: Error = instance.module_init(plugin, config)
		if err != OK:
			module.state = ModuleState.FAILED
			module.last_error = "Module init failed with error code: %d" % err
			MCPLog.error("Failed to initialize module '%s': %s" % [module.name, module.last_error])
			if instance is Node:
				instance.queue_free()
			elif instance.has_method("free"):
				instance.free()
			return err
	
	module.instance = instance
	module.state = ModuleState.LOADED
	module.load_time = (Time.get_ticks_msec() - start_time) / 1000.0
	module.retry_count = 0  # Reset retry count on success
	
	MCPLog.info("Module '%s' loaded successfully in %.2fs" % [module.name, module.load_time])
	return OK


func unload_module(module: ModuleInstance) -> void:
	if module.state == ModuleState.UNLOADED or not module.instance:
		return
	
	# Call cleanup if module has the interface
	if module.instance.has_method("module_cleanup"):
		module.instance.module_cleanup()
	
	# Free the instance
	if module.instance is Node:
		if module.instance.get_parent():
			module.instance.get_parent().remove_child(module.instance)
		module.instance.queue_free()
	elif module.instance.has_method("free"):
		module.instance.free()
	
	module.instance = null
	module.state = ModuleState.UNLOADED
	MCPLog.info("Module '%s' unloaded" % module.name)


func reload_module(module: ModuleInstance, plugin: EditorPlugin, config: Dictionary) -> Error:
	MCPLog.info("Reloading module '%s'..." % module.name)
	
	# Save state if possible
	var saved_state: Dictionary = {}
	if module.instance and module.instance.has_method("module_get_state"):
		saved_state = module.instance.module_get_state()
	
	# Unload
	unload_module(module)
	
	# Load
	var err := load_module(module, plugin, config)
	if err != OK:
		return err
	
	# Restore state if possible
	if not saved_state.is_empty() and module.instance and module.instance.has_method("module_restore_state"):
		var restore_err: Error = module.instance.module_restore_state(saved_state)
		if restore_err != OK:
			MCPLog.warn("Module '%s' loaded but state restoration failed: %d" % [module.name, restore_err])
	
	return OK


func get_module_state(module: ModuleInstance) -> Dictionary:
	if not module.instance or not module.instance.has_method("module_get_state"):
		return {}
	return module.instance.module_get_state()


func check_module_health(module: ModuleInstance) -> bool:
	if module.state != ModuleState.LOADED or not module.instance:
		return false
	
	if not module.instance.has_method("module_health_check"):
		return true  # No health check means assumed healthy
	
	return module.instance.module_health_check()
