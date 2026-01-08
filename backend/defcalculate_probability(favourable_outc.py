def calculate_probability(favourable_outcomes,total_outcomes):
 if total_outcomes == 0:
    return 0
 return favourable_outcomes/total_outcomes
total_outcomes=6
favourable_outcomes=1
probability=calculate_probability(favourable_outcomes,total_outcomes)
print(f"The probability of rolling a 3 is: {probability:.2f}")
