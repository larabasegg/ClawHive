# ── Region ──
variable "aws_region" {
  description = "AWS region to deploy into"
  type        = string
  default     = "eu-west-1"
}

# ── Naming ──
variable "project" {
  description = "Project name used for resource naming and tagging"
  type        = string
  default     = "clawhive"
}

# ── Networking ──
variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

# ── Compute ──
variable "ec2_instance_type" {
  description = "EC2 instance type for ECS cluster"
  type        = string
  default     = "t3.large"
}

# ── Database ──
variable "rds_instance_class" {
  description = "RDS instance class"
  type        = string
  default     = "db.t4g.micro"
}

variable "rds_allocated_storage" {
  description = "RDS storage in GB"
  type        = number
  default     = 20
}

variable "rds_deletion_protection" {
  description = "Enable RDS deletion protection"
  type        = bool
  default     = true
}

# ── LLM Provider Keys (user-provided) ──
variable "anthropic_api_key" {
  description = "Anthropic API key (optional if openai_api_key is set)"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openai_api_key" {
  description = "OpenAI API key (optional if anthropic_api_key is set)"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openclaw_primary_model" {
  description = "Optional OpenClaw primary model override written into persisted config on startup"
  type        = string
  default     = ""
}

variable "openclaw_force_agent_model_overrides" {
  description = "When true, OPENCLAW_PRIMARY_MODEL also rewrites existing per-agent model overrides on startup"
  type        = bool
  default     = false
}

# ── Channel tokens (all optional) ──
variable "telegram_bot_token" {
  description = "Telegram bot token"
  type        = string
  default     = ""
  sensitive   = true
}

variable "telegram_secret_token" {
  description = "Telegram webhook secret token"
  type        = string
  default     = ""
  sensitive   = true
}

variable "slack_bot_token" {
  description = "Slack bot token"
  type        = string
  default     = ""
  sensitive   = true
}

variable "slack_signing_secret" {
  description = "Slack signing secret for webhook verification"
  type        = string
  default     = ""
  sensitive   = true
}

variable "slack_app_token" {
  description = "Slack app-level token (xapp-...) required by OpenClaw to register the Slack HTTP webhook listener"
  type        = string
  default     = ""
  sensitive   = true
}

variable "discord_bot_token" {
  description = "Discord bot token"
  type        = string
  default     = ""
  sensitive   = true
}

variable "twilio_auth_token" {
  description = "Twilio auth token for WhatsApp webhook verification"
  type        = string
  default     = ""
  sensitive   = true
}

# ── Security ──
variable "allow_public_register" {
  description = "Allow public user self-registration (false = require admin approval or invite code)"
  type        = bool
  default     = false
}

variable "injection_policy" {
  description = "Injection policy: block or warn"
  type        = string
  default     = "block"
  validation {
    condition     = contains(["block", "warn"], var.injection_policy)
    error_message = "injection_policy must be 'block' or 'warn'."
  }
}
