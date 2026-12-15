using System.Text.Json;
using System.Text.Json.Serialization;

namespace Estetica.Api.Json;

/// <summary>
/// Permite deserializar cualquier enum tanto desde texto (ej. "Pagada", "Mixta", case-insensitive)
/// como desde entero (ej. 1), manteniendo la serialización numérica estándar compatible con todo el frontend.
/// </summary>
public sealed class FlexibleEnumJsonConverterFactory : JsonConverterFactory
{
    public override bool CanConvert(Type typeToConvert)
    {
        var underlying = Nullable.GetUnderlyingType(typeToConvert) ?? typeToConvert;
        return underlying.IsEnum;
    }

    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
    {
        var isNullable = Nullable.GetUnderlyingType(typeToConvert) != null;
        var enumType = Nullable.GetUnderlyingType(typeToConvert) ?? typeToConvert;
        var converterType = isNullable
            ? typeof(NullableFlexibleEnumConverter<>).MakeGenericType(enumType)
            : typeof(FlexibleEnumConverter<>).MakeGenericType(enumType);
        return (JsonConverter)Activator.CreateInstance(converterType)!;
    }

    private sealed class FlexibleEnumConverter<TEnum> : JsonConverter<TEnum> where TEnum : struct, Enum
    {
        public override TEnum Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType == JsonTokenType.Number && reader.TryGetInt32(out var intVal))
            {
                return (TEnum)Enum.ToObject(typeof(TEnum), intVal);
            }

            if (reader.TokenType == JsonTokenType.String)
            {
                var str = reader.GetString()?.Trim();
                if (!string.IsNullOrEmpty(str))
                {
                    if (int.TryParse(str, out var parsedInt))
                    {
                        return (TEnum)Enum.ToObject(typeof(TEnum), parsedInt);
                    }
                    if (Enum.TryParse<TEnum>(str, ignoreCase: true, out var parsedEnum))
                    {
                        return parsedEnum;
                    }
                }
            }

            throw new JsonException($"Valor inválido para el enum {typeof(TEnum).Name}.");
        }

        public override void Write(Utf8JsonWriter writer, TEnum value, JsonSerializerOptions options)
        {
            writer.WriteNumberValue(Convert.ToInt32(value));
        }
    }

    private sealed class NullableFlexibleEnumConverter<TEnum> : JsonConverter<TEnum?> where TEnum : struct, Enum
    {
        private readonly FlexibleEnumConverter<TEnum> _inner = new();

        public override TEnum? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType == JsonTokenType.Null) return null;
            if (reader.TokenType == JsonTokenType.String && string.IsNullOrWhiteSpace(reader.GetString())) return null;
            return _inner.Read(ref reader, typeof(TEnum), options);
        }

        public override void Write(Utf8JsonWriter writer, TEnum? value, JsonSerializerOptions options)
        {
            if (!value.HasValue)
            {
                writer.WriteNullValue();
                return;
            }
            _inner.Write(writer, value.Value, options);
        }
    }
}
