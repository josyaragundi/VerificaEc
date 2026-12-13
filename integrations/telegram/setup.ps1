param(
    [ValidatePattern('^@?[A-Za-z0-9_]{5,32}$')]
    [string] $ExpectedBot,
    [switch] $MigrateVerificaEC,
    [string] $WebhookSecretFile
)

$ErrorActionPreference = 'Stop'
$webhook = 'https://verificaec-guayas.josyaragundip20.workers.dev/api/telegram/webhook'
$project = Join-Path $PSScriptRoot '../..'

function Invoke-BotApi {
    param([string] $MethodName, [hashtable] $Body = @{})

    try {
        $result = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/$MethodName" `
            -Method Post -ContentType 'application/json' -Body (ConvertTo-Json $Body -Depth 5) `
            -TimeoutSec 15 -MaximumRedirection 0
    } catch {
        # La URL de la API contiene el token. No imprimir la excepción original.
        throw "Telegram no pudo completar $MethodName. Verifica el token y la conexión."
    }
    if ($result.ok -ne $true) {
        throw "Telegram no aceptó la operación $MethodName."
    }
    return $result.result
}

function Get-WebhookStatus {
    param([hashtable] $Headers = @{}, [string] $Body)
    $params = @{
        Uri = $webhook
        Method = 'Post'
        TimeoutSec = 15
        MaximumRedirection = 0
    }
    if ($Headers.Count) { $params.Headers = $Headers }
    if ($null -ne $Body) {
        $params.ContentType = 'application/json'
        $params.Body = $Body
    }
    try {
        return [int](Invoke-WebRequest @params).StatusCode
    } catch {
        $response = $_.Exception.Response
        if ($response) { return [int]$response.StatusCode }
        throw 'No se pudo comprobar el webhook de VerificaEC.'
    }
}

function Read-SecretText {
    $secure = Read-Host 'Pega el token de BotFather (entrada oculta)' -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
}

function New-WebhookSecret {
    param([string] $Value)
    $bytes = [Text.Encoding]::UTF8.GetBytes("verificaec/telegram-webhook/v1:$Value")
    $sha = New-Object Security.Cryptography.SHA256Managed
    try {
        $hash = $sha.ComputeHash($bytes)
        return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
    } finally {
        $sha.Dispose()
    }
}

$routeStatus = Get-WebhookStatus
if ($routeStatus -notin 401, 503) {
    throw 'La ruta de Telegram no está lista en el Worker publicado.'
}

$token = Read-SecretText
if ($token -cnotmatch '\A[0-9]{1,20}:[A-Za-z0-9_-]{20,100}\z') {
    throw 'El valor no tiene el formato de un token de BotFather.'
}

try {
    $bot = Invoke-BotApi 'getMe'
    if ($ExpectedBot -and $bot.username -ine $ExpectedBot.TrimStart('@')) {
        throw "El token no corresponde a @$($ExpectedBot.TrimStart('@'))."
    }
    $existing = Invoke-BotApi 'getWebhookInfo'
    if ($existing.url -and $existing.url -cne $webhook) {
        $previousVerifica = @(
            'https://verificaec.edge-rag.workers.dev/api/telegram/webhook'
            'https://verificaec-guayas.edge-rag.workers.dev/api/telegram/webhook'
        )
        if (-not $ExpectedBot -or -not $MigrateVerificaEC -or $existing.url -cnotin $previousVerifica) {
            throw 'El bot ya usa otro webhook. Solo se puede migrar un webhook anterior de VerificaEC con el usuario del bot indicado.'
        }
        Write-Host 'El webhook anterior de VerificaEC se moverá al dominio nuevo.'
    }
    Write-Host "Configurando @$($bot.username) para VerificaEC."

    if ($WebhookSecretFile) {
        $secret = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $WebhookSecretFile).Path).Trim()
        if ($secret -cnotmatch '\A[A-Za-z0-9_-]{32,128}\z') {
            throw 'El secreto preparado para el webhook no es válido.'
        }
    } else {
        $secret = New-WebhookSecret $token

        Push-Location -LiteralPath $project
        $previousAccount = $env:CLOUDFLARE_ACCOUNT_ID
        try {
            $env:CLOUDFLARE_ACCOUNT_ID = '7a5b4c0d45c6cb8e698ef34cc6f1cb6d'
            # El proceso de Wrangler recibe solo la clave del webhook por stdin.
            $secret | pnpm --filter '@verifica-ec/worker' exec wrangler secret put TELEGRAM_WEBHOOK_SECRET --env review
            if ($LASTEXITCODE -ne 0) { throw 'Wrangler no pudo guardar el secreto en el Worker.' }
        } finally {
            $env:CLOUDFLARE_ACCOUNT_ID = $previousAccount
            Pop-Location
        }
    }

    $checkStatus = 0
    for ($attempt = 1; $attempt -le 10 -and $checkStatus -ne 204; $attempt++) {
        try {
            $checkStatus = Get-WebhookStatus `
                @{ 'X-Telegram-Bot-Api-Secret-Token' = $secret } '{"update_id":0}'
        } catch {
            $checkStatus = 0
        }
        if ($checkStatus -ne 204 -and $attempt -lt 10) {
            Start-Sleep -Seconds 2
        }
    }
    if ($checkStatus -ne 204) {
        throw 'El Worker no ha confirmado la clave del webhook después de esperar. Repite la activación.'
    }
    Invoke-BotApi 'setMyCommands' @{
        commands = @(
            @{ command = 'start'; description = 'Iniciar VerificaEC' },
            @{ command = 'ayuda'; description = 'Ver ejemplos de consulta' },
            @{ command = 'cita'; description = 'Cotejar una cita exacta' }
        )
    } | Out-Null

    Invoke-BotApi 'setWebhook' @{
        url = $webhook
        secret_token = $secret
        allowed_updates = @('message')
        max_connections = 4
    } | Out-Null
    $registered = Invoke-BotApi 'getWebhookInfo'
    if ($registered.url -cne $webhook) {
        throw 'Telegram no confirmó el webhook de VerificaEC.'
    }

    Write-Host "Bot conectado. Abre https://t.me/$($bot.username) y envía /start."
} finally {
    $token = $null
    $secret = $null
}
