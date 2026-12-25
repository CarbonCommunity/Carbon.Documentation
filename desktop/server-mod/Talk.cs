using System;
using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading;

namespace MapTest;

/// <summary>What the app asks for, as one line of JSON.</summary>
/// <param name="Url">Where the server and the players download the map. A new address for every version, as both keep what they got from an old one.</param>
/// <param name="File">The same map on this computer.</param>
/// <param name="At">Where to put the players. Without it they stay where they are.</param>
public record Order(string Url, string File, float[] At);

/// <summary>What the app is told. Every line starts with @map, as the server writes a lot more there.</summary>
/// <param name="State">started: the server takes players. changing, changed: the map. refused: this map can't be used, the old one stays. broken: the server has to be started again.</param>
/// <param name="Memory">What the server takes, in MB.</param>
public record News(string State, string Url = null, double? Seconds = null, long? Memory = null, string Problem = null);

/// <summary>The app talks with the server through its input and output, so there is no port or password.</summary>
public static class Talk
{
	private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };
	private static readonly ConcurrentQueue<Order> Orders = new();

	public static void Listen() => new Thread(() =>
	{
		while (Console.In.ReadLine() is { } line)
		{
			if (!line.StartsWith('{')) continue;
			try
			{
				Orders.Enqueue(JsonSerializer.Deserialize<Order>(line, Options));
			}
			catch (JsonException ex)
			{
				Say(new News("refused", Problem: ex.Message));
			}
		}
	}) { IsBackground = true, Name = "Map test" }.Start();

	/// <summary>The newest one. Those before it are out of date.</summary>
	public static Order Next()
	{
		Order newest = null;
		while (Orders.TryDequeue(out var order)) newest = order;
		return newest;
	}

	public static void Say(News news) => Console.Out.WriteLine("@map " + JsonSerializer.Serialize(news, Options));
}
