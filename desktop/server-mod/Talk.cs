using System;
using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading;

namespace MapTest;

/// <summary>What the app asks for, as one line of JSON.</summary>
/// <param name="Url">Where the server and the players download the map. A new address for every version, as both keep what they got from an old one. Without it the map stays, and the players only go somewhere.</param>
/// <param name="File">The same map on this computer.</param>
/// <param name="At">Where to put the players. Without it they stay where they are.</param>
/// <param name="End">The test is over.</param>
public record Order(string Url, string File, float[] At, bool End = false);

/// <summary>What the app is told. Every line starts with @map, as the server writes a lot more there.</summary>
/// <param name="State">started: the server takes players. joined, left: somebody did. changing, changed: the map. refused: this map can't be used, the old one stays. broken: the server has to be started again. ended: nobody is on it any more. making: a map, with Text and Part. made: it is at Url.</param>
/// <param name="Memory">What the server takes, in MB.</param>
public record News(string State, string Url = null, double? Seconds = null, long? Memory = null, string Problem = null, string Text = null, double? Part = null, bool? HasPicture = null);

/// <summary>The app talks with the server through its input and output, so there is no port or password.</summary>
public static class Talk
{
	private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };
	private static readonly ConcurrentQueue<Order> Orders = new();
	private static volatile bool _isOver;

	public static void Listen() => new Thread(() =>
	{
		while (Console.In.ReadLine() is { } line)
		{
			if (!line.StartsWith('{')) continue;
			try
			{
				var order = JsonSerializer.Deserialize<Order>(line, Options);
				if (order.End) _isOver = true;
				else Orders.Enqueue(order);
			}
			catch (JsonException ex)
			{
				Say(new News("refused", Problem: ex.Message));
			}
		}
	}) { IsBackground = true, Name = "Map test" }.Start();

	/// <summary>Whether the test is over. True only once.</summary>
	public static bool IsOver()
	{
		if (!_isOver) return false;
		_isOver = false;
		return true;
	}

	/// <summary>What to do next. A map that is followed by a newer one is out of date.</summary>
	public static Order Next()
	{
		Order next = null;
		while (Orders.TryDequeue(out var order)) next = order.Url == null && next != null ? next with { At = order.At } : order;
		return next;
	}

	public static void Say(News news) => Console.Out.WriteLine("@map " + JsonSerializer.Serialize(news, Options));
}
